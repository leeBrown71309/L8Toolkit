//! Window effects, off until the user turns them on: windows pour into their
//! icon in the dock and out of it (the genie), and wobble while dragged (held
//! back for now, see `WOBBLE_READY`).
//!
//! - `genie`, `jelly`, `mesh`, `minimize_button`, `trial`: the shapes and the
//!   decisions, pure and unit tested.
//! - `platform::WindowEffects`: its own thread, which waits for Windows'
//!   events and draws. It only exists while an effect is on, and sleeps
//!   between two animations.
//! - this module: the settings, and what the effects need to know of the dock.

pub mod genie;
pub mod jelly;
pub mod mesh;
pub mod minimize_button;
mod trial;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Manager};

use crate::admin_helper;
use crate::dock;
use crate::json_file;
use crate::notch;
use crate::platform::{self, WindowEffects};
use crate::settings::{AnimationSpeed, AppSettings};
use trial::{Outcome, Plan, Trial};

const TRIAL_FILE_NAME: &str = "window-effects-trial.json";

/// The wobble is held back until it looks right: its motion and what shows
/// around the dragged window need more work. Off whatever the saved settings
/// say. Same flag in dock-animations-section.tsx.
const WOBBLE_READY: bool = false;

/// A window's visible rectangle on screen, physical px.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Frame {
    pub left: f32,
    pub top: f32,
    pub width: f32,
    pub height: f32,
}

/// Where a window goes when minimised.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IconTarget {
    pub neck: genie::Neck,
    /// The dock's window: the effect passes under it.
    pub dock: isize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EffectOptions {
    pub genie: bool,
    pub wobble: bool,
    pub genie_duration: Duration,
}

/// What the effects ask the app, from their own thread.
pub struct EffectsHost {
    /// A window's icon in the dock. None: no dock to go to.
    pub icon_of: Box<dyn Fn(isize) -> Option<IconTarget> + Send>,
    /// A fullscreen app is in front: windows are left alone.
    pub paused: Box<dyn Fn() -> bool + Send>,
    /// The windows these effects animate: the app leaves administrators'
    /// windows to its helper while it runs, and the helper takes only those.
    pub owns: Box<dyn Fn(isize) -> bool + Send>,
}

pub struct WindowEffectsService {
    engine: Mutex<Option<WindowEffects>>,
    /// Windows refused: shown in Settings.
    unavailable: AtomicBool,
    trial: PathBuf,
}

impl WindowEffectsService {
    pub fn new(data_dir: PathBuf) -> Self {
        Self { engine: Mutex::default(), unavailable: AtomicBool::new(false), trial: data_dir.join(TRIAL_FILE_NAME) }
    }

    fn engine(&self) -> std::sync::MutexGuard<'_, Option<WindowEffects>> {
        self.engine.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn note(&self, build: &str, outcome: Outcome) -> bool {
        let trial = Trial { build: build.to_string(), outcome };
        json_file::write_atomically(&self.trial, &Some(trial))
            .map_err(|error| log::warn!("Cannot note how the window effects went: {error}"))
            .is_ok()
    }

    fn start(&self, app: &AppHandle, options: EffectOptions, asked: bool) -> Result<WindowEffects, String> {
        let build = platform::windows_build();
        let last: Option<Trial> = json_file::read_or_default(&self.trial);
        let plan = trial::plan(last.as_ref(), &build, asked);
        // Without the note, a crash would come back at every start: not worth it.
        if plan == Plan::GiveUp || (plan == Plan::Try && !self.note(&build, Outcome::Trying)) {
            return Err(format!("they did not work on this Windows build ({build})"));
        }
        let (for_icons, for_pause, for_owner) = (app.clone(), app.clone(), app.clone());
        let host = EffectsHost {
            icon_of: Box::new(move |window| dock::icon_of_window(&for_icons, window)),
            paused: Box::new(move || notch::is_fullscreen_app_focused(&for_pause)),
            owns: Box::new(move |window| !admin_helper::takes_window(&for_owner, window)),
        };
        let started = WindowEffects::start(host, options);
        if plan == Plan::Try {
            self.note(&build, if started.is_ok() { Outcome::Works } else { Outcome::Fails });
        }
        started
    }
}

fn options_of(settings: &AppSettings) -> EffectOptions {
    EffectOptions {
        // The windows go to the dock: no dock, no genie.
        genie: settings.window_effects.genie && settings.dock.enabled,
        wobble: WOBBLE_READY && settings.window_effects.wobble,
        genie_duration: Duration::from_millis(match settings.dock.animation.speed {
            AnimationSpeed::Slow => 480,
            AnimationSpeed::Normal => 330,
            AnimationSpeed::Fast => 230,
        }),
    }
}

/// What the administrator helper plays on administrators' windows: the same.
pub fn helper_options(settings: &AppSettings) -> Option<EffectOptions> {
    let options = options_of(settings);
    (options.genie || options.wobble).then_some(options)
}

/// Once at startup: gives back the windows a crash left hidden, then starts.
pub fn initialize(app: &AppHandle, data_dir: PathBuf, settings: &AppSettings) {
    platform::recover_windows();
    app.manage(WindowEffectsService::new(data_dir));
    configure(app, settings, false);
}

/// Applies the settings: starts, changes or stops the effects. `asked`: the
/// user just turned one on.
pub fn configure(app: &AppHandle, settings: &AppSettings, asked: bool) {
    admin_helper::send_effects(app, helper_options(settings));
    let service = app.state::<WindowEffectsService>();
    let options = options_of(settings);
    let mut engine = service.engine();
    if !options.genie && !options.wobble {
        service.unavailable.store(false, Ordering::Relaxed);
        if engine.take().is_some() {
            log::info!("Window effects off");
        }
        return;
    }
    if let Some(engine) = engine.as_ref() {
        return engine.set_options(options);
    }
    let started = service.start(app, options, asked);
    service.unavailable.store(started.is_err(), Ordering::Relaxed);
    match started {
        Ok(started) => {
            // Hidden while it wobbles, a window must come back whatever happens to us.
            dock::start_guard(app);
            log::info!("Window effects on: {options:?}");
            *engine = Some(started);
        }
        Err(error) => log::warn!("Window effects are unavailable: {error}"),
    }
}

/// An effect is on, but Windows refused it.
pub fn is_unavailable(app: &AppHandle) -> bool {
    app.try_state::<WindowEffectsService>().is_some_and(|service| service.unavailable.load(Ordering::Relaxed))
}

/// The app stops: whatever is under way ends at once.
pub fn shutdown(app: &AppHandle) {
    if let Some(service) = app.try_state::<WindowEffectsService>() {
        service.engine().take();
    }
}

/// Minimises a window from the dock, into its icon when the genie is on.
pub fn minimize(app: &AppHandle, window: isize) {
    if admin_helper::takes_window(app, window) && admin_helper::minimize(app, window) {
        return;
    }
    match app.state::<WindowEffectsService>().engine().as_ref() {
        Some(engine) => engine.minimize(window),
        None => platform::minimize_window(window),
    }
}

/// Brings a window to the front from the dock, out of its icon when it was minimised.
pub fn activate(app: &AppHandle, window: isize) {
    if admin_helper::takes_window(app, window) && admin_helper::restore(app, window) {
        return;
    }
    match app.state::<WindowEffectsService>().engine().as_ref() {
        Some(engine) if platform::is_minimized(window) => engine.restore(window),
        _ => platform::activate_window(window),
    }
}
