//! Displays: brightness and a few other settings of every connected screen.
//!
//! - `caps`: capabilities string parsing and value conversions (pure, tested).
//! - `schedule`: whether a time falls in the evening (pure, tested).
//! - this module: the monitor list, the DDC/CI probing, the writes, presets
//!   and the evening mode.
//!
//! Evening mode saves the screens' settings (`displays/before-evening.json`)
//! before giving them their evening settings, and puts the saved ones back
//! in the morning: what the user had set comes back exactly, even when the
//! app was restarted in between.
//!
//! Probing a monitor over DDC/CI (its capabilities, then its values) is the
//! risky part: Microsoft notes that some monitor and driver pairs crash
//! Windows when probed. So monitors are only probed when the Displays tab is
//! opened, what they support is remembered (`displays/monitors.json`) instead
//! of asked again, and every probe is bracketed by a marker file. A marker
//! still there at the next start means the system went down during that
//! probe: the monitor is set aside until the user retries it in Settings.
//!
//! Writes are queued, latest value wins, and sent at a bounded pace: DDC/CI
//! is slow and monitors store their settings in memory that wears out.

mod caps;
mod schedule;

use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::PathBuf;
use std::sync::{Condvar, Mutex, MutexGuard};
use std::thread;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

pub use caps::Control;
use caps::{from_percent, parse_vcp_codes, to_percent, MUTE_OFF, MUTE_ON};

use crate::json_file;
use crate::platform::{self, DisplayInfo};
use crate::settings::{DisplaysSettings, ProfileValues, ScreenValues, SettingsStore};
use schedule::{period_at, Period};

pub const DISPLAYS_CHANGED_EVENT: &str = "displays:changed";
const KNOWN_FILE: &str = "monitors.json";
/// Present only while a monitor is being probed (see the module docs).
const PROBE_MARKER_FILE: &str = "probing.txt";
/// The screens' settings saved when evening mode starts, put back after it.
const BEFORE_EVENING_FILE: &str = "before-evening.json";
/// Pause between two batches of writes: a dragged slider sends ~12 values a second.
const WRITE_PACE: Duration = Duration::from_millis(80);
/// The order controls are offered in.
const DDC_CONTROLS: [Control; 6] =
    [Control::Brightness, Control::Contrast, Control::Volume, Control::Mute, Control::Input, Control::ColorPreset];
/// Bumped when probing learns more: monitors known by an older version are
/// probed once again (version 2 added the color presets).
const KNOWN_VERSION: u32 = 2;
/// How often evening mode looks at the clock.
const SCHEDULE_TICK: Duration = Duration::from_secs(30);

/// Where a screen stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DisplayStatus {
    /// Being asked what it supports.
    Probing,
    Ready,
    /// No answer over DDC/CI (switched off in its menu, a dock, a TV...).
    Unsupported,
    /// Set aside after the system went down while probing it.
    Blocked,
}

/// What the widget and Settings draw for one screen. Levels are percentages.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayView {
    pub id: String,
    /// Model name; empty when Windows has none (most built-in panels).
    pub name: String,
    pub internal: bool,
    pub primary: bool,
    pub status: DisplayStatus,
    pub brightness: Option<u8>,
    pub contrast: Option<u8>,
    pub volume: Option<u8>,
    pub muted: Option<bool>,
    /// Current input source (MCCS value), and the ones the monitor lists.
    pub input: Option<u8>,
    pub inputs: Vec<u8>,
    /// Current color preset (MCCS value), and the ones the monitor lists.
    pub color_preset: Option<u8>,
    pub color_presets: Vec<u8>,
}

/// What a monitor supports, remembered across starts.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct KnownMonitor {
    controls: Vec<Control>,
    inputs: Vec<u8>,
    color_presets: Vec<u8>,
    /// The system went down while probing it.
    blocked: bool,
    /// `KNOWN_VERSION` when it was probed.
    version: u32,
}

/// A connected screen and what was last read from it.
#[derive(Debug, Clone)]
struct Monitor {
    info: DisplayInfo,
    status: DisplayStatus,
    /// Raw maximum of each level control (monitors do not all count to 100).
    maximums: HashMap<Control, u32>,
    /// Percentages for levels, raw values for mute and input.
    values: HashMap<Control, u32>,
    controls: Vec<Control>,
    inputs: Vec<u8>,
    color_presets: Vec<u8>,
}

#[derive(Default)]
struct State {
    monitors: Vec<Monitor>,
    known: BTreeMap<String, KnownMonitor>,
    refreshing: bool,
}

pub struct DisplaysService {
    directory: PathBuf,
    state: Mutex<State>,
    pending: Mutex<BTreeMap<(String, Control), u32>>,
    written: Condvar,
}

impl DisplaysService {
    /// Reads what is known about the monitors. A probe marker left by the
    /// previous run blocks the monitor it names.
    pub fn load(directory: PathBuf) -> Self {
        let mut known: BTreeMap<String, KnownMonitor> = json_file::read_or_default(&directory.join(KNOWN_FILE));
        let marker = directory.join(PROBE_MARKER_FILE);
        if let Ok(id) = fs::read_to_string(&marker) {
            let id = id.trim().to_string();
            if !id.is_empty() {
                log::warn!(
                    "Displays: the last run ended while probing a monitor; it is set aside until retried in Settings"
                );
                known.entry(id).or_default().blocked = true;
                if let Err(error) = json_file::write_atomically(&directory.join(KNOWN_FILE), &known) {
                    log::warn!("Displays: cannot remember the blocked monitor: {error}");
                }
            }
            if let Err(error) = fs::remove_file(&marker) {
                log::warn!("Displays: cannot remove the probe marker: {error}");
            }
        }
        DisplaysService {
            directory,
            state: Mutex::new(State { known, ..State::default() }),
            pending: Mutex::new(BTreeMap::new()),
            written: Condvar::new(),
        }
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn views(&self) -> Vec<DisplayView> {
        self.lock().monitors.iter().map(view).collect()
    }

    fn save_known(&self, known: &BTreeMap<String, KnownMonitor>) {
        if let Err(error) = json_file::write_atomically(&self.directory.join(KNOWN_FILE), known) {
            log::warn!("Displays: cannot save what the monitors support: {error}");
        }
    }

    fn set_marker(&self, id: Option<&str>) {
        let marker = self.directory.join(PROBE_MARKER_FILE);
        let result = match id {
            Some(id) => fs::create_dir_all(&self.directory).and_then(|()| fs::write(&marker, id)),
            None => fs::remove_file(&marker),
        };
        if let Err(error) = result {
            log::warn!("Displays: probe marker: {error}");
        }
    }
}

fn view(monitor: &Monitor) -> DisplayView {
    let level = |control: Control| {
        monitor.controls.contains(&control).then(|| monitor.values.get(&control).map(|&value| value as u8)).flatten()
    };
    DisplayView {
        id: monitor.info.id.clone(),
        name: monitor.info.name.clone(),
        internal: monitor.info.internal,
        primary: monitor.info.primary,
        status: monitor.status,
        brightness: level(Control::Brightness),
        contrast: level(Control::Contrast),
        volume: level(Control::Volume),
        muted: monitor
            .controls
            .contains(&Control::Mute)
            .then(|| monitor.values.get(&Control::Mute).map(|&value| value == MUTE_ON))
            .flatten(),
        input: choice(monitor, Control::Input),
        inputs: monitor.inputs.clone(),
        color_preset: choice(monitor, Control::ColorPreset),
        color_presets: monitor.color_presets.clone(),
    }
}

/// A choice setting's current value (the low byte: some monitors set more).
fn choice(monitor: &Monitor, control: Control) -> Option<u8> {
    monitor
        .controls
        .contains(&control)
        .then(|| monitor.values.get(&control).map(|&value| (value & 0xFF) as u8))
        .flatten()
}

fn publish(app: &AppHandle) {
    let views = app.state::<DisplaysService>().views();
    if let Err(error) = app.emit(DISPLAYS_CHANGED_EVENT, views) {
        log::warn!("Cannot send the displays: {error}");
    }
}

/// Starts the writer and the evening mode watch. Nothing is probed until
/// the tab is opened, or evening mode is on.
pub fn start(app: &AppHandle) {
    let handle = app.clone();
    if let Err(error) = thread::Builder::new().name("display-writer".into()).spawn(move || write_loop(&handle)) {
        log::error!("Cannot start the display writer: {error}");
    }
    let handle = app.clone();
    if let Err(error) = thread::Builder::new().name("display-evening".into()).spawn(move || evening_loop(&handle)) {
        log::error!("Cannot start the evening mode: {error}");
    }
}

/// Evening mode: when the evening starts the screens take their evening
/// settings, when it ends they get theirs back. Also at startup, since a
/// time may have passed while the app was closed; turning the mode off in
/// the evening puts the settings back at once.
fn evening_loop(app: &AppHandle) {
    let mut last: Option<Period> = None;
    loop {
        let settings: DisplaysSettings = app.state::<SettingsStore>().read(|settings| settings.displays.clone());
        let evening = &settings.evening;
        if settings.enabled && evening.enabled {
            let period = period_at(platform::local_minutes_of_day(), evening.end_minutes, evening.start_minutes);
            if last != Some(period) {
                match period {
                    Period::Evening => start_evening(app, &evening.screens),
                    Period::Morning => end_evening(app),
                }
                last = Some(period);
            }
        } else {
            if last == Some(Period::Evening) {
                end_evening(app);
            }
            last = None;
        }
        thread::sleep(SCHEDULE_TICK);
    }
}

/// Saves the screens' settings (unless already saved: the app restarted in
/// the evening), then gives them their evening settings.
pub fn start_evening(app: &AppHandle, evening: &ScreenValues) {
    let service = app.state::<DisplaysService>();
    ensure_listed(app);
    let saved = service.directory.join(BEFORE_EVENING_FILE);
    if !saved.exists() {
        let current = current_values(&service);
        if let Err(error) = json_file::write_atomically(&saved, &current) {
            log::warn!("Displays: cannot save the settings before evening mode: {error}");
        }
    }
    log::info!("Displays: evening mode on");
    apply_values(app, evening);
}

/// Puts back the settings saved when evening mode started.
pub fn end_evening(app: &AppHandle) {
    let service = app.state::<DisplaysService>();
    let saved = service.directory.join(BEFORE_EVENING_FILE);
    if !saved.exists() {
        return;
    }
    let before: ScreenValues = json_file::read_or_default(&saved);
    ensure_listed(app);
    log::info!("Displays: evening mode off, settings put back");
    apply_values(app, &before);
    if let Err(error) = fs::remove_file(&saved) {
        log::warn!("Displays: cannot remove the saved settings: {error}");
    }
}

/// True while the screens wear their evening settings.
pub fn evening_active(app: &AppHandle) -> bool {
    app.state::<DisplaysService>().directory.join(BEFORE_EVENING_FILE).exists()
}

/// Applies a preset's settings to the screens connected now.
pub fn apply_preset(app: &AppHandle, preset_id: &str) {
    let screens = app.state::<SettingsStore>().read(|settings| {
        settings.displays.presets.iter().find(|preset| preset.id == preset_id).map(|preset| preset.screens.clone())
    });
    if let Some(screens) = screens {
        ensure_listed(app);
        apply_values(app, &screens);
    }
}

/// Lists and reads the screens when that was never done (the tab was not opened).
fn ensure_listed(app: &AppHandle) {
    let service = app.state::<DisplaysService>();
    let listed = service.lock().monitors.iter().any(|monitor| monitor.status == DisplayStatus::Ready);
    if !listed {
        refresh_now(app);
    }
}

/// What the ready screens show now, as settings that can be put back.
fn current_values(service: &DisplaysService) -> ScreenValues {
    service
        .lock()
        .monitors
        .iter()
        .filter(|monitor| monitor.status == DisplayStatus::Ready)
        .map(|monitor| {
            let level = |control: Control| {
                monitor
                    .controls
                    .contains(&control)
                    .then(|| monitor.values.get(&control).map(|&value| value.min(100) as u8))
                    .flatten()
            };
            let values = ProfileValues {
                brightness: level(Control::Brightness),
                contrast: level(Control::Contrast),
                color_preset: choice(monitor, Control::ColorPreset),
            };
            (monitor.info.id.clone(), values)
        })
        .collect()
}

/// Sends saved settings to the screens connected now that support them.
fn apply_values(app: &AppHandle, screens: &ScreenValues) {
    let service = app.state::<DisplaysService>();
    let ready: Vec<(String, Vec<Control>)> = service
        .lock()
        .monitors
        .iter()
        .filter(|monitor| monitor.status == DisplayStatus::Ready)
        .map(|monitor| (monitor.info.id.clone(), monitor.controls.clone()))
        .collect();
    for (id, controls) in ready {
        let Some(values) = screens.get(&id) else { continue };
        let wanted = [
            (Control::Brightness, values.brightness),
            (Control::Contrast, values.contrast),
            (Control::ColorPreset, values.color_preset),
        ];
        for (control, value) in wanted {
            if let (Some(value), true) = (value, controls.contains(&control)) {
                set(app, &id, control, u32::from(value));
            }
        }
    }
    publish(app);
}

/// Lists the screens again and reads their settings, in the background.
/// Called when the Displays tab opens: plugged or unplugged screens show up.
pub fn refresh(app: &AppHandle) {
    {
        let service = app.state::<DisplaysService>();
        let mut state = service.lock();
        if state.refreshing {
            return;
        }
        state.refreshing = true;
    }
    let handle = app.clone();
    let spawned = thread::Builder::new().name("display-refresh".into()).spawn(move || {
        refresh_now(&handle);
        handle.state::<DisplaysService>().lock().refreshing = false;
    });
    if let Err(error) = spawned {
        app.state::<DisplaysService>().lock().refreshing = false;
        log::error!("Cannot refresh the displays: {error}");
    }
}

fn refresh_now(app: &AppHandle) {
    let service = app.state::<DisplaysService>();
    let infos = match platform::list_displays() {
        Ok(infos) => infos,
        Err(error) => {
            log::warn!("Displays: {error}");
            return;
        }
    };
    {
        let mut state = service.lock();
        let previous = std::mem::take(&mut state.monitors);
        state.monitors = infos
            .into_iter()
            .map(|info| {
                let kept = previous.iter().find(|monitor| monitor.info.id == info.id);
                let known = state.known.get(&info.id);
                let blocked = !info.internal && known.is_some_and(|known| known.blocked);
                Monitor {
                    status: if blocked {
                        DisplayStatus::Blocked
                    } else {
                        kept.map_or(DisplayStatus::Probing, |monitor| monitor.status)
                    },
                    maximums: kept.map(|monitor| monitor.maximums.clone()).unwrap_or_default(),
                    values: kept.map(|monitor| monitor.values.clone()).unwrap_or_default(),
                    controls: kept.map(|monitor| monitor.controls.clone()).unwrap_or_default(),
                    inputs: kept.map(|monitor| monitor.inputs.clone()).unwrap_or_default(),
                    color_presets: kept.map(|monitor| monitor.color_presets.clone()).unwrap_or_default(),
                    info,
                }
            })
            .collect();
    }
    publish(app);

    let monitors: Vec<Monitor> = service.lock().monitors.clone();
    for monitor in monitors {
        if monitor.status == DisplayStatus::Blocked {
            continue;
        }
        let updated = if monitor.info.internal { read_internal(monitor) } else { read_external(&service, monitor) };
        let mut state = service.lock();
        if let Some(slot) = state.monitors.iter_mut().find(|candidate| candidate.info.id == updated.info.id) {
            *slot = updated;
        }
        drop(state);
        publish(app);
    }
}

fn read_internal(mut monitor: Monitor) -> Monitor {
    match platform::internal_brightness() {
        Ok(Some(percent)) => {
            monitor.controls = vec![Control::Brightness];
            monitor.values.insert(Control::Brightness, u32::from(percent));
            monitor.status = DisplayStatus::Ready;
        }
        Ok(None) => monitor.status = DisplayStatus::Unsupported,
        Err(error) => {
            log::info!("Displays: built-in brightness unavailable: {error}");
            monitor.status = DisplayStatus::Unsupported;
        }
    }
    monitor
}

/// Asks an external monitor what it supports (once, then remembered) and
/// reads its current values, under the probe marker.
fn read_external(service: &DisplaysService, mut monitor: Monitor) -> Monitor {
    let gdi_name = monitor.info.gdi_name.clone();
    let known = service
        .lock()
        .known
        .get(&monitor.info.id)
        .cloned()
        .filter(|known| !known.controls.is_empty() && known.version >= KNOWN_VERSION);
    service.set_marker(Some(&monitor.info.id));

    let (controls, inputs, color_presets) = match known {
        Some(known) => (known.controls, known.inputs, known.color_presets),
        None => discover(&gdi_name),
    };
    monitor.maximums.clear();
    monitor.values.clear();
    for &control in &controls {
        match platform::ddc_get(&gdi_name, control.vcp_code()) {
            Ok((current, maximum)) if control.is_level() => {
                monitor.maximums.insert(control, maximum);
                monitor.values.insert(control, u32::from(to_percent(current, maximum)));
            }
            Ok((current, _)) => {
                monitor.values.insert(control, current);
            }
            Err(error) => log::debug!("Displays: {error}"),
        }
    }
    service.set_marker(None);

    // Only what answered is offered; a monitor that answered nothing is left
    // unremembered, so turning DDC/CI on in its menu is picked up next time.
    let answered: Vec<Control> = controls.into_iter().filter(|control| monitor.values.contains_key(control)).collect();
    monitor.status = if answered.is_empty() { DisplayStatus::Unsupported } else { DisplayStatus::Ready };
    if !answered.is_empty() {
        let mut state = service.lock();
        state.known.insert(
            monitor.info.id.clone(),
            KnownMonitor {
                controls: answered.clone(),
                inputs: inputs.clone(),
                color_presets: color_presets.clone(),
                blocked: false,
                version: KNOWN_VERSION,
            },
        );
        let known = state.known.clone();
        drop(state);
        service.save_known(&known);
    }
    monitor.controls = answered;
    monitor.inputs = inputs;
    monitor.color_presets = color_presets;
    monitor
}

/// The controls a monitor lists in its capabilities, with the input sources
/// and color presets it offers; when it does not answer that request,
/// brightness and contrast are tried directly.
fn discover(gdi_name: &str) -> (Vec<Control>, Vec<u8>, Vec<u8>) {
    match platform::ddc_capabilities(gdi_name) {
        Ok(capabilities) => {
            let codes = parse_vcp_codes(&capabilities);
            let listed = |control: Control| codes.get(&control.vcp_code()).cloned().unwrap_or_default();
            let (inputs, color_presets) = (listed(Control::Input), listed(Control::ColorPreset));
            // A choice with fewer than two listed values has nothing to switch to.
            let controls = DDC_CONTROLS
                .into_iter()
                .filter(|control| codes.contains_key(&control.vcp_code()))
                .filter(|control| match control {
                    Control::Input => inputs.len() > 1,
                    Control::ColorPreset => color_presets.len() > 1,
                    _ => true,
                })
                .collect();
            (controls, inputs, color_presets)
        }
        Err(error) => {
            log::info!("Displays: {error}; trying brightness and contrast directly");
            (vec![Control::Brightness, Control::Contrast], Vec::new(), Vec::new())
        }
    }
}

/// Queues a new value: a percentage for levels, 0/1 for mute, the MCCS value
/// for the input source. The latest value of each setting wins.
pub fn set(app: &AppHandle, id: &str, control: Control, value: u32) {
    let service = app.state::<DisplaysService>();
    let value = if control.is_level() { value.min(100) } else { value };
    {
        let mut state = service.lock();
        if let Some(monitor) = state.monitors.iter_mut().find(|monitor| monitor.info.id == id) {
            let stored = if control == Control::Mute {
                if value != 0 {
                    MUTE_ON
                } else {
                    MUTE_OFF
                }
            } else {
                value
            };
            monitor.values.insert(control, stored);
        }
    }
    service.pending.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).insert((id.to_string(), control), value);
    service.written.notify_one();
}

fn write_loop(app: &AppHandle) {
    let service = app.state::<DisplaysService>();
    loop {
        let batch = {
            let mut pending = service.pending.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            while pending.is_empty() {
                pending = service.written.wait(pending).unwrap_or_else(|poisoned| poisoned.into_inner());
            }
            std::mem::take(&mut *pending)
        };
        for ((id, control), value) in batch {
            let target = service
                .lock()
                .monitors
                .iter()
                .find(|monitor| monitor.info.id == id)
                .map(|monitor| (monitor.info.clone(), monitor.maximums.get(&control).copied().unwrap_or(100)));
            let Some((info, maximum)) = target else { continue };
            let result = if info.internal {
                platform::set_internal_brightness(value.min(100) as u8)
            } else {
                let raw = match control {
                    _ if control.is_level() => from_percent(value as u8, maximum),
                    Control::Mute => {
                        if value != 0 {
                            MUTE_ON
                        } else {
                            MUTE_OFF
                        }
                    }
                    _ => value,
                };
                platform::ddc_set(&info.gdi_name, control.vcp_code(), raw)
            };
            if let Err(error) = result {
                log::warn!("Displays: {error}");
            }
        }
        thread::sleep(WRITE_PACE);
    }
}

/// Lets a monitor set aside after a crash be probed again.
pub fn retry(app: &AppHandle, id: &str) {
    let service = app.state::<DisplaysService>();
    let known = {
        let mut state = service.lock();
        if let Some(known) = state.known.get_mut(id) {
            known.blocked = false;
        }
        if let Some(monitor) = state.monitors.iter_mut().find(|monitor| monitor.info.id == id) {
            monitor.status = DisplayStatus::Probing;
        }
        state.known.clone()
    };
    service.save_known(&known);
    publish(app);
    refresh(app);
}

/// Puts the screens to sleep, after a short pause: the click that asked for
/// it would otherwise wake them right away.
pub fn turn_off() {
    let spawned = thread::Builder::new().name("display-sleep".into()).spawn(|| {
        thread::sleep(Duration::from_millis(600));
        if let Err(error) = platform::turn_off_displays() {
            log::warn!("{error}");
        }
    });
    if let Err(error) = spawned {
        log::warn!("Cannot turn the screens off: {error}");
    }
}

/// Whether the widget is on (checked by the commands).
pub fn enabled(app: &AppHandle) -> bool {
    app.state::<SettingsStore>().read(|settings| settings.displays.enabled)
}
