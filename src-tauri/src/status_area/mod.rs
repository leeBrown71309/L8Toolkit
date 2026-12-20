//! The status area: the taskbar's system items (background apps, network,
//! sound, battery, clock) in a small pill in the top-right corner, in the
//! notch's spirit. Hovering an item drops a tongue under it with the basics;
//! clicking pours the pill into a panel with the details.
//!
//! Like the dock, the page only draws: Rust owns the window, decides when it
//! takes the pointer (only over what the page draws), closes the panel on a
//! press elsewhere, and feeds the page the system's state. That state comes
//! from Windows' own change notifications where it has them; the battery is
//! read once a second (one cheap system call) and sent only when it changes.

pub mod bluetooth;
mod geometry;
pub mod network;
pub mod quick;
pub mod sound;
pub mod tray;

use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

pub use geometry::DrawnRect;
use geometry::{WindowFrame, WINDOW_HEIGHT, WINDOW_WIDTH};

use crate::notch;
use crate::platform::{self, PowerMode, PowerStatus, ShellVerb};
use crate::settings::{SettingsStore, StatusAreaSettings, StatusItem};

pub const WINDOW_LABEL: &str = "status-area";

pub mod events {
    /// The power state changed (PowerStatus, or null without one).
    pub const POWER: &str = "status-area:power";
    /// The pointer came onto the pill ([x, y] in CSS px) or left it (null).
    pub const HOVER: &str = "status-area:hover";
    /// A press elsewhere: the open panel folds back.
    pub const DISMISS: &str = "status-area:dismiss";
}

const TICK: Duration = Duration::from_millis(50);
/// ~100 ms on the pill before it reacts, so passing by does not.
const HOVER_DWELL_TICKS: u32 = 2;
/// ~150 ms away before the tongue folds back (crossing a gap between items).
const LEAVE_TICKS: u32 = 3;
const POWER_EVERY_TICKS: u32 = 20;
/// The optional quick settings (night light, airplane mode...), ~2 s, and only
/// the ones shown on the pill.
const QUICK_EVERY_TICKS: u32 = 40;
/// The mixer, while the sound panel shows it (apps start and stop playing).
const MIXER_EVERY_TICKS: u32 = 10;
const WINDOW_CHECK_EVERY_TICKS: u32 = 4;
/// Forgiving margin around the idle pill (CSS px): it is small.
const IDLE_PADDING: f64 = 4.0;
/// Folded away (hidden at rest), the pill comes back when the pointer is
/// pushed against the top edge above it this long (~250 ms, like the notch):
/// nothing shows the target, and pointers often just pass by.
const TOP_EDGE_DWELL_TICKS: u32 = 5;
/// The page folds the pill into the edge before the window hides.
const FOLD_SETTLE_DELAY: Duration = Duration::from_millis(420);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusAreaSnapshot {
    pub power: Option<PowerStatus>,
    pub sound: sound::SoundView,
    pub network: network::NetworkView,
    pub tray: Vec<tray::TrayIconView>,
    pub bluetooth: platform::BluetoothSnapshot,
    pub quick: platform::QuickSettings,
}

/// A Windows Settings page the panels link to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SystemPage {
    Power,
    Network,
    Sound,
    DateTime,
    Notifications,
    /// Windows' own Wi-Fi picker, which asks for passwords.
    WifiNetworks,
    /// The location switch that lets apps read Wi-Fi names.
    Location,
    Bluetooth,
    AirplaneMode,
    Vpn,
    Hotspot,
    Language,
}

impl SystemPage {
    fn uri(self) -> &'static str {
        match self {
            SystemPage::Power => "ms-settings:powersleep",
            SystemPage::Network => "ms-settings:network",
            SystemPage::Sound => "ms-settings:sound",
            SystemPage::DateTime => "ms-settings:dateandtime",
            SystemPage::Notifications => "ms-settings:notifications",
            SystemPage::WifiNetworks => "ms-availablenetworks:",
            SystemPage::Location => "ms-settings:privacy-location",
            SystemPage::Bluetooth => "ms-settings:bluetooth",
            SystemPage::AirplaneMode => "ms-settings:network-airplanemode",
            SystemPage::Vpn => "ms-settings:network-vpn",
            SystemPage::Hotspot => "ms-settings:network-mobilehotspot",
            SystemPage::Language => "ms-settings:regionlanguage",
        }
    }
}

#[derive(Default)]
struct State {
    frame: Option<WindowFrame>,
    /// What the page draws: the pill, its tongue or its panel.
    rects: Vec<DrawnRect>,
    /// The window takes the pointer (it is over the pill).
    interactive: bool,
    panel_open: bool,
    page_ready: bool,
    /// The window steps aside for fullscreen apps.
    stepped_aside: bool,
    /// The pill is drawn; false while it is folded into the screen's edge
    /// (hidden at rest), when `rects` say where it would be.
    present: bool,
    /// Bumped by every on/off change, to cancel a pending hide.
    sync_generation: u64,
    power: Option<PowerStatus>,
}

#[derive(Default)]
pub struct StatusAreaController {
    state: Mutex<State>,
}

impl StatusAreaController {
    fn state(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

fn settings(app: &AppHandle) -> StatusAreaSettings {
    app.state::<SettingsStore>().read(|settings| settings.status_area.clone())
}

fn window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(WINDOW_LABEL)
}

fn log_failure<T, E: std::fmt::Display>(action: &str, outcome: Result<T, E>) {
    if let Err(error) = outcome {
        log::warn!("Cannot {action}: {error}");
    }
}

/// Called once at startup.
pub fn initialize(app: &AppHandle) {
    let controller = StatusAreaController::default();
    controller.state().power = platform::power_status();
    app.manage(controller);
    sound::start(app);
    network::start(app);
    tray::start(app);
    bluetooth::start(app);
    start_watcher(app.clone());
    sync(app);
    // The warm tint left on when the app last stopped comes back.
    let handle = app.clone();
    thread::spawn(move || quick::apply_night_light(&handle));
}

/// Shows or removes the pill according to the settings. Switched off, the
/// page folds it back into the screen's edge (it reads the setting too); the
/// window hides once that motion is over.
fn sync(app: &AppHandle) {
    let generation = {
        let controller = app.state::<StatusAreaController>();
        let mut state = controller.state();
        state.sync_generation += 1;
        state.sync_generation
    };
    if !settings(app).enabled {
        {
            let controller = app.state::<StatusAreaController>();
            let mut state = controller.state();
            state.interactive = false;
            state.panel_open = false;
        }
        let Some(window) = window(app) else {
            return;
        };
        log_failure("make the status area click-through", window.set_ignore_cursor_events(true));
        let app = app.clone();
        thread::spawn(move || {
            thread::sleep(FOLD_SETTLE_DELAY);
            let current = app.state::<StatusAreaController>().state().sync_generation;
            if current == generation && !settings(&app).enabled {
                if let Some(window) = self::window(&app) {
                    log_failure("hide the status area", window.hide());
                }
            }
        });
        return;
    }
    match window(app) {
        Some(_) => place(app),
        None => create_window(app),
    }
}

/// The settings changed: on, off, or something the page redraws by itself.
pub fn settings_changed(app: &AppHandle, previous: &StatusAreaSettings) {
    if settings(app).enabled != previous.enabled {
        sync(app);
    }
    // The background apps item may have been switched on or off.
    tray::sync(app);
    // Items may have been added: read their state now, not at the next tick.
    // The reads are system calls that can block: not on the caller's thread.
    let current = settings(app);
    let quick_changed = current.items != previous.items
        || current.enabled != previous.enabled
        || current.night_light != previous.night_light
        || current.night_light_warmth != previous.night_light_warmth;
    if quick_changed {
        let app = app.clone();
        thread::spawn(move || {
            quick::apply_night_light(&app);
            quick::refresh(&app, true);
        });
    }
}

/// The shown items in the order the user dragged them into on the pill. Only
/// a reordering of the items already shown counts: a stale page cannot show or
/// hide one.
pub fn set_items(app: &AppHandle, wanted: &[StatusItem]) {
    let mut next = app.state::<SettingsStore>().get();
    let Some(items) = reordered(&next.status_area.items, wanted) else {
        return;
    };
    next.status_area.items = items;
    if let Err(error) = crate::settings_sync::apply(app, next) {
        log::warn!("Cannot save the status area's order: {error}");
    }
}

/// `wanted` when it holds exactly the items of `current`, in another order.
fn reordered(current: &[StatusItem], wanted: &[StatusItem]) -> Option<Vec<StatusItem>> {
    let same_items = current.len() == wanted.len()
        && wanted.iter().all(|item| current.contains(item))
        && current.iter().all(|item| wanted.contains(item));
    (same_items && current != wanted).then(|| wanted.to_vec())
}

/// A point of the page (CSS px) on the screen (physical px).
fn to_screen(app: &AppHandle, x: f64, y: f64) -> Option<(i32, i32)> {
    let frame = app.state::<StatusAreaController>().state().frame?;
    Some((frame.left + (x * frame.scale).round() as i32, frame.top + (y * frame.scale).round() as i32))
}

fn create_window(app: &AppHandle) {
    // Window creation must not block the event loop: do it from a worker.
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let created = WebviewWindowBuilder::new(&app, WINDOW_LABEL, WebviewUrl::App("index.html".into()))
            .title("L8 Status")
            .additional_browser_args(crate::webview_memory::BROWSER_ARGUMENTS)
            .inner_size(WINDOW_WIDTH, WINDOW_HEIGHT)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .focused(false)
            // Like the taskbar's tray, a click leaves the focus where it is.
            .focusable(false)
            .visible(false)
            .build();
        match created {
            Ok(window) => {
                log_failure("make the status area click-through", window.set_ignore_cursor_events(true));
                // It shares the notch's theme, applied to windows that exist.
                crate::appearance::apply(&app);
                place(&app);
            }
            Err(error) => log::error!("Cannot create the status area window: {error}"),
        }
    });
}

/// Puts the window in the top-right corner of the primary monitor, and
/// shows it once the page has drawn itself.
fn place(app: &AppHandle) {
    if !settings(app).enabled {
        return;
    }
    let Some(window) = window(app) else {
        return;
    };
    let monitor = match app.primary_monitor() {
        Ok(Some(monitor)) => monitor,
        Ok(None) => return log::warn!("No primary monitor for the status area"),
        Err(error) => return log::warn!("Cannot read the primary monitor: {error}"),
    };
    let position = monitor.position();
    let size = monitor.size();
    let screen = (position.x, position.y, position.x + size.width as i32, position.y + size.height as i32);
    let frame = WindowFrame::top_right(screen, monitor.scale_factor());
    let shown = {
        let controller = app.state::<StatusAreaController>();
        let mut state = controller.state();
        state.frame = Some(frame);
        state.page_ready && !state.stepped_aside
    };
    // Position first so the size is applied with the target monitor's DPI.
    log_failure("place the status area", window.set_position(PhysicalPosition::new(frame.left, frame.top)));
    log_failure("size the status area", window.set_size(PhysicalSize::new(frame.width as u32, frame.height as u32)));
    if shown {
        show_window(&window);
    }
}

/// Through Tauri, not a raw ShowWindow: the window library keeps its own idea
/// of the visibility and re-applies it whenever another flag changes.
fn show_window(window: &WebviewWindow) {
    if !window.is_visible().unwrap_or(false) {
        log_failure("show the status area", window.show());
    }
}

/// The page drew itself: the window can be shown.
pub fn page_ready(app: &AppHandle) {
    app.state::<StatusAreaController>().state().page_ready = true;
    place(app);
}

pub fn snapshot(app: &AppHandle) -> StatusAreaSnapshot {
    let power = app.state::<StatusAreaController>().state().power;
    StatusAreaSnapshot {
        power,
        sound: sound::view(app),
        network: network::view(app),
        tray: tray::icons(app),
        bluetooth: bluetooth::view(),
        quick: quick::view(app),
    }
}

/// What the page draws now, whether its panel is open, and whether the pill
/// is on screen at all.
pub fn set_layout(app: &AppHandle, rects: Vec<DrawnRect>, panel_open: bool, present: bool) {
    let controller = app.state::<StatusAreaController>();
    let mut state = controller.state();
    state.rects = geometry::valid_rects(rects);
    state.panel_open = panel_open;
    state.present = present;
}

pub fn set_power_mode(app: &AppHandle, mode: PowerMode) -> Result<(), String> {
    platform::set_power_mode(mode)?;
    refresh_power(app);
    Ok(())
}

pub fn open_system_page(page: SystemPage) -> Result<(), String> {
    platform::shell_open(page.uri(), ShellVerb::Open)
}

fn refresh_power(app: &AppHandle) {
    let power = platform::power_status();
    let changed = {
        let controller = app.state::<StatusAreaController>();
        let mut state = controller.state();
        let changed = state.power != power;
        state.power = power;
        changed
    };
    if changed {
        log_failure("update the power state", app.emit_to(WINDOW_LABEL, events::POWER, power));
    }
}

fn set_interactive(app: &AppHandle, interactive: bool, hover: Option<(f64, f64)>) {
    {
        let controller = app.state::<StatusAreaController>();
        let mut state = controller.state();
        if state.interactive == interactive {
            return;
        }
        state.interactive = interactive;
    }
    if let Some(window) = window(app) {
        log_failure("set the status area's clicks", window.set_ignore_cursor_events(!interactive));
    }
    let payload = hover.map(|(x, y)| [x, y]);
    log_failure("tell the status area it is hovered", app.emit_to(WINDOW_LABEL, events::HOVER, payload));
}

/// Fullscreen apps (games, videos) get the whole screen.
fn sync_fullscreen(app: &AppHandle) {
    let covered = notch::is_covered_by_fullscreen_app(app);
    let (changed, ready) = {
        let controller = app.state::<StatusAreaController>();
        let mut state = controller.state();
        let changed = state.stepped_aside != covered;
        state.stepped_aside = covered;
        (changed, state.page_ready)
    };
    let Some(window) = window(app) else {
        return;
    };
    if changed && covered {
        set_interactive(app, false, None);
        log_failure("hide the status area for a fullscreen app", window.hide());
    } else if !covered && ready {
        // Also brings it back if something else hid it (WebView2, Windows).
        show_window(&window);
    }
}

/// Counts consecutive ticks a condition held.
#[derive(Default)]
struct Dwell(u32);

impl Dwell {
    fn update(&mut self, holds: bool) -> u32 {
        self.0 = if holds { self.0 + 1 } else { 0 };
        self.0
    }
}

#[derive(Default)]
struct PointerWatch {
    on: Dwell,
    away: Dwell,
    was_down: bool,
}

/// One pass of the pointer logic: when the window takes the pointer, and a
/// press outside the open panel folds it.
fn follow_pointer(app: &AppHandle, watch: &mut PointerWatch) {
    let (frame, rects, interactive, panel_open, stepped_aside, present) = {
        let controller = app.state::<StatusAreaController>();
        let state = controller.state();
        (state.frame, state.rects.clone(), state.interactive, state.panel_open, state.stepped_aside, state.present)
    };
    let (Some(frame), Some((x, y))) = (frame, platform::cursor_position()) else {
        return;
    };
    if stepped_aside {
        return;
    }
    let button_down = platform::left_button_down();
    let pressed = button_down && !watch.was_down;
    watch.was_down = button_down;
    let padding = if interactive || panel_open { 0.0 } else { IDLE_PADDING };
    // Folded away, only the screen's top edge above the pill calls it back.
    let over = if present || interactive {
        frame.is_over(&rects, padding, x, y)
    } else {
        frame.is_on_top_edge_above(&rects, x, y)
    };

    if panel_open && pressed && !over {
        log::debug!("Press outside the status panel: folding it");
        app.state::<StatusAreaController>().state().panel_open = false;
        log_failure("fold the status panel", app.emit_to(WINDOW_LABEL, events::DISMISS, ()));
    }

    if !interactive {
        // A held button is a drag from elsewhere: it must not wake the pill.
        // An open panel takes the pointer back at once.
        let needed = match (panel_open, present) {
            (true, _) => 1,
            (false, true) => HOVER_DWELL_TICKS,
            (false, false) => TOP_EDGE_DWELL_TICKS,
        };
        if watch.on.update(over && !button_down) >= needed {
            watch.on.0 = 0;
            set_interactive(app, true, Some(frame.local_point(x, y)));
        }
        return;
    }
    // Keep the pointer while a button is held (a slider being dragged).
    if watch.away.update(!over && !button_down) >= LEAVE_TICKS {
        watch.away.0 = 0;
        set_interactive(app, false, None);
    }
}

/// Polls the pointer and the battery. Nothing at all while the pill is off.
fn start_watcher(app: AppHandle) {
    let spawned = thread::Builder::new().name("status-area-watch".into()).spawn(move || {
        let mut tick = 0u32;
        let mut watch = PointerWatch::default();
        loop {
            thread::sleep(TICK);
            tick = tick.wrapping_add(1);
            if !settings(&app).enabled || window(&app).is_none() {
                continue;
            }
            if tick.is_multiple_of(POWER_EVERY_TICKS) {
                refresh_power(&app);
            }
            if tick.is_multiple_of(QUICK_EVERY_TICKS) {
                quick::refresh(&app, false);
            }
            if tick.is_multiple_of(MIXER_EVERY_TICKS) {
                sound::refresh_apps(&app);
            }
            if tick.is_multiple_of(WINDOW_CHECK_EVERY_TICKS) {
                sync_fullscreen(&app);
            }
            follow_pointer(&app, &mut watch);
        }
    });
    if let Err(error) = spawned {
        log::error!("Cannot start the status area watcher: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use StatusItem::{Battery, Clock, Network, Sound};

    #[test]
    fn a_new_order_of_the_same_items_is_accepted() {
        assert_eq!(reordered(&[Network, Sound, Clock], &[Clock, Network, Sound]), Some(vec![Clock, Network, Sound]));
    }

    #[test]
    fn the_same_order_changes_nothing() {
        assert_eq!(reordered(&[Network, Sound], &[Network, Sound]), None);
    }

    #[test]
    fn an_order_that_adds_drops_or_repeats_an_item_is_refused() {
        assert_eq!(reordered(&[Network, Sound], &[Network, Sound, Battery]), None, "an item more");
        assert_eq!(reordered(&[Network, Sound], &[Network]), None, "an item less");
        assert_eq!(reordered(&[Network, Sound], &[Sound, Sound]), None, "a repeated item");
        assert_eq!(reordered(&[Network, Sound], &[Sound, Battery]), None, "another item");
    }
}
