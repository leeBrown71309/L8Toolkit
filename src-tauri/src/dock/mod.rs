//! L8's dock (prototype): replaces the Windows taskbar while enabled.
//!
//! The dock is a transparent always-on-top window at the bottom of the
//! primary monitor, and of every other monitor when "dock on every screen" is
//! on (see `screens`). Rust owns everything Windows-related: the taskbar
//! takeover (see `takeover`), the reserved strip, the auto-hide reveal, which
//! part of each window takes the pointer, and the list of open windows; the
//! pages only draw them. The apps are shared by all docks; the reveal, the
//! pointer and the strip belong to each dock.

mod apps;
mod geometry;
mod jump_list;
mod menu;
mod moved_apps;
mod popover;
mod recent_apps;
mod screens;
mod stack_drop;
mod stacks;
mod start_menu;
mod takeover;
mod volume_keys;
mod windows_key;

use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

pub use apps::DockApp;
use geometry::{bar_height, window_height, DockGeometry};
pub use menu::MenuAction;
pub use popover::{ItemAction, PreviewSlot, POPOVER_WINDOW_LABEL};
pub use recent_apps::RecentApp;
use recent_apps::RecentApps;
pub use screens::{is_dock_label, PRIMARY_LABEL as DOCK_WINDOW_LABEL};
pub use stacks::{is_hidden, StackEntry};
pub use start_menu::StartAction;
pub use takeover::run_guard_if_requested as run_taskbar_guard_if_requested;
use takeover::Takeover;

use crate::platform::{self, ScreenRect, ShellVerb, SystemShortcut, VolumeState};
use crate::settings::{DockMode, DockSettings, Gap, Material, PinnedApp, SettingsStore, StartMenuKind};
use crate::settings_sync;
use crate::settings_window::{self, SettingsSection};
use crate::window_effects::{self, IconTarget};

pub mod events {
    /// The apps shown in the dock changed.
    pub const APPS: &str = "dock:apps";
    /// The auto-hidden dock comes in (true) or goes away (false).
    pub const REVEAL: &str = "dock:reveal";
    /// Whether folders are being dragged over this dock (bool): it makes room for a stack.
    pub const FOLDER_DRAG: &str = "dock:folder-drag";
    /// The pointer came onto the dock (true) or left it (false).
    pub const HOVER: &str = "dock:hover";
    /// Window previews stand on the dock (true) or are gone (false): one
    /// piece with it, the dock drops its rim light and shadow meanwhile.
    pub const PREVIEWS: &str = "dock:previews";
    /// A volume key was pressed: the new volume, for the dock's volume bar.
    pub const KEY_VOLUME: &str = "dock:key-volume";
}

/// Bar width used until the page reports the one its content needs.
const DEFAULT_BAR_WIDTH: f64 = 420.0;
const MIN_BAR_WIDTH: f64 = 120.0;

const TICK: Duration = Duration::from_millis(50);
/// An auto-hidden dock that came in for the volume bar stays this long after the last key.
const KEY_VOLUME_HOLD: Duration = Duration::from_millis(1600);
/// How often the pinned apps are checked for an update that moved them: a minute.
const PINS_CHECK_EVERY_TICKS: u32 = 1200;
/// The open windows are read every 300 ms (one cheap enumeration).
const APPS_REFRESH_EVERY_TICKS: u32 = 6;
/// Previews close ~250 ms after the pointer left both them and the dock.
const PREVIEWS_LEAVE_TICKS: u32 = 5;
/// Explorer is checked every 100 ms for a taskbar it rebuilt (two cheap queries).
const TASKBAR_CHECK_EVERY_TICKS: u32 = 2;
/// The list of screens is read every 500 ms, to follow one plugged in or out.
const SCREENS_CHECK_EVERY_TICKS: u32 = 10;
/// ~100 ms against the bottom edge before the auto-hidden dock comes in.
const REVEAL_DWELL_TICKS: u32 = 2;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DockSnapshot {
    pub apps: Vec<DockApp>,
    pub mode: DockMode,
    pub revealed: bool,
}

/// What every dock shows: the same apps on each screen.
#[derive(Default)]
struct SharedState {
    apps: Vec<DockApp>,
    /// App ids in dock order, kept across refreshes.
    order: Vec<String>,
    /// The last window of another app that had the focus (clicking the dock
    /// gives it the focus, which must not change what is "active").
    active_window: isize,
}

/// What belongs to one dock window, on its own screen.
#[derive(Default)]
struct DockState {
    /// Logical bar width the page asked for.
    bar_width: Option<f64>,
    revealed: bool,
    /// The window takes the pointer (it is over the dock).
    interactive: bool,
    /// The window steps aside for fullscreen apps.
    stepped_aside: bool,
    /// The page has drawn itself: showing the window earlier gets it hidden
    /// again when WebView2 finishes starting.
    page_ready: bool,
    /// Taskbar handle when the strip was reserved: Explorer forgets app bars
    /// when it restarts (new handle), so the strip is reserved again.
    reserved_with: Option<isize>,
    geometry: Option<DockGeometry>,
    /// An auto-hidden dock stays in until then, wherever the pointer is (the volume bar shows).
    held_until: Option<Instant>,
    /// The dock's window, 0 until it is placed.
    handle: isize,
    icons: Vec<DockIcon>,
}

/// An app's icon (or its group's) as the page lays it out, logical px.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DockIcon {
    /// The app's id, or "group:<id>".
    key: String,
    /// Its middle, from the middle of the dock.
    offset: f64,
    width: f64,
}

#[derive(Default)]
pub struct DockController {
    shared: Mutex<SharedState>,
    /// One entry per dock window, by label.
    docks: Mutex<BTreeMap<String, DockState>>,
}

impl DockController {
    fn shared(&self) -> std::sync::MutexGuard<'_, SharedState> {
        self.shared.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn docks(&self) -> std::sync::MutexGuard<'_, BTreeMap<String, DockState>> {
        self.docks.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

fn settings(app: &AppHandle) -> DockSettings {
    app.state::<SettingsStore>().read(|settings| settings.dock.clone())
}

fn dock_window(app: &AppHandle, label: &str) -> Option<WebviewWindow> {
    app.get_webview_window(label)
}

/// The docks that exist now (their state is kept as long as they do).
fn dock_labels(app: &AppHandle) -> Vec<String> {
    app.state::<DockController>().docks().keys().cloned().collect()
}

fn window_handle(window: &WebviewWindow) -> isize {
    #[cfg(windows)]
    if let Ok(hwnd) = window.hwnd() {
        return hwnd.0 as isize;
    }
    0
}

/// The native handles of every dock window (to raise them above a popover).
pub fn dock_handles(app: &AppHandle) -> Vec<isize> {
    dock_labels(app).iter().filter_map(|label| dock_window(app, label)).map(|window| window_handle(&window)).collect()
}

fn is_active(app: &AppHandle) -> bool {
    app.try_state::<Takeover>().is_some_and(|takeover| takeover.is_held())
}

fn log_failure<T, E: std::fmt::Display>(action: &str, outcome: Result<T, E>) {
    if let Err(error) = outcome {
        log::warn!("Cannot {action}: {error}");
    }
}

/// Tells every dock page (the apps are the same on each screen).
fn emit_to_docks<S: Serialize + Clone>(app: &AppHandle, action: &str, event: &str, payload: S) {
    for label in dock_labels(app) {
        log_failure(action, app.emit_to(label.as_str(), event, payload.clone()));
    }
}

/// Gives the taskbar back if a previous run died holding it, then applies
/// the settings. Called once at startup.
pub fn initialize(app: &AppHandle, data_dir: PathBuf) {
    app.manage(RecentApps::load(&data_dir));
    let takeover = Takeover::new(data_dir);
    takeover.recover();
    takeover::install_panic_restore();
    app.manage(takeover);
    app.manage(DockController::default());
    app.manage(popover::PopoverController::default());
    app.manage(windows_key::WindowsKeyService::default());
    app.manage(volume_keys::VolumeKeysService::default());
    stack_drop::start(app);
    start_watcher(app.clone());
    sync(app);
}

/// Applies the dock settings: takes the taskbar's place or gives it back.
pub fn sync(app: &AppHandle) {
    let dock = settings(app);
    windows_key::sync(app, &dock);
    volume_keys::sync(app, &dock);
    let takeover = app.state::<Takeover>();
    if !dock.enabled {
        for label in dock_labels(app) {
            release_strip(app, &label);
            if let Some(window) = dock_window(app, &label) {
                log_failure("hide the dock", window.hide());
            }
        }
        takeover.give_back();
        return;
    }
    takeover.take();
    takeover.set_secondary(dock.all_screens);
    reconcile(app, true);
}

/// Gives everything back before the app exits.
pub fn shutdown(app: &AppHandle) {
    if app.try_state::<Takeover>().is_none() {
        return;
    }
    windows_key::release(app);
    volume_keys::release(app);
    for label in dock_labels(app) {
        release_strip(app, &label);
    }
    app.state::<Takeover>().give_back();
}

pub fn monitor_rect(monitor: &Monitor) -> ScreenRect {
    let position = monitor.position();
    let size = monitor.size();
    (position.x, position.y, position.x + size.width as i32, position.y + size.height as i32)
}

/// The screens other than the primary one, in the order their docks are named.
pub fn secondary_monitors(app: &AppHandle) -> Vec<Monitor> {
    let Ok(Some(primary)) = app.primary_monitor() else {
        return Vec::new();
    };
    let monitors = app.available_monitors().unwrap_or_default();
    let rects: Vec<ScreenRect> = monitors.iter().map(monitor_rect).collect();
    screens::secondary_screens(&rects, monitor_rect(&primary))
        .into_iter()
        .filter_map(|rect| monitors.iter().find(|monitor| monitor_rect(monitor) == rect).cloned())
        .collect()
}

/// The screen a dock stands on, None once it is gone.
fn monitor_of(app: &AppHandle, label: &str) -> Option<Monitor> {
    match screens::secondary_index(label) {
        None => app.primary_monitor().ok().flatten(),
        Some(index) => secondary_monitors(app).into_iter().nth(index),
    }
}

/// Makes the docks match the settings and the screens: creates the missing
/// ones, removes those whose screen is gone, places them all. `reset` starts
/// each dock from its resting state (the settings changed); without it a
/// dock that is already there keeps its reveal and pointer.
fn reconcile(app: &AppHandle, reset: bool) {
    let all_screens = settings(app).all_screens;
    let wanted = screens::wanted_labels(all_screens, secondary_monitors(app).len());
    for label in dock_labels(app).into_iter().filter(|label| !wanted.contains(label)) {
        remove_dock(app, &label);
    }
    let mode = settings(app).mode;
    for label in wanted {
        let is_new = {
            let controller = app.state::<DockController>();
            let mut docks = controller.docks();
            let is_new = !docks.contains_key(&label);
            let state = docks.entry(label.clone()).or_default();
            if is_new || reset {
                // Fixed: always in. Auto-hide: starts away, the bottom edge calls it.
                state.revealed = mode == DockMode::Reserved;
                state.interactive = false;
            }
            is_new
        };
        match dock_window(app, &label) {
            Some(_) => {
                place(app, &label);
                emit_reveal(app, &label);
            }
            None if is_new || reset => create_window(app, label),
            None => {}
        }
    }
}

/// A screen was unplugged (or the setting turned off): its dock goes away.
fn remove_dock(app: &AppHandle, label: &str) {
    release_strip(app, label);
    let geometry = app.state::<DockController>().docks().get(label).and_then(|state| state.geometry);
    if geometry.is_some_and(|geometry| popover::anchored_on(app, |x, y| geometry.holds(x, y))) {
        popover::close(app, false);
    }
    app.state::<DockController>().docks().remove(label);
    if let Some(window) = dock_window(app, label) {
        // `destroy`, not `close`: closing a dock is refused on purpose.
        log_failure("remove a dock", window.destroy());
    }
    log::info!("The {label} dock is gone");
}

fn create_window(app: &AppHandle, label: String) {
    // Window creation must not block the event loop: do it from a worker.
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let created = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
            .title("L8 Dock")
            .additional_browser_args(crate::webview_memory::BROWSER_ARGUMENTS)
            .inner_size(DEFAULT_BAR_WIDTH, window_height(settings(&app).icon_size))
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .focused(false)
            // Like the taskbar, a click on the dock leaves the focus where it
            // is: the app in front stays "active" and a second click minimises it.
            .focusable(false)
            .visible(false)
            .build();
        match created {
            Ok(window) => {
                let theme = crate::appearance::window_theme(settings(&app).appearance.theme);
                log_failure("set the dock's theme", window.set_theme(theme));
                // The popover is shared by every dock: created with the first.
                if app.get_webview_window(POPOVER_WINDOW_LABEL).is_none() {
                    popover::create_window(&app);
                }
                place(&app, &label);
                emit_reveal(&app, &label);
            }
            Err(error) => log::error!("Cannot create the {label} dock window: {error}"),
        }
    });
}

/// Sizes and places a dock at the bottom of its monitor, reserving its strip
/// in the fixed mode. Window calls happen outside the state lock: they wait
/// for the main thread, which may itself be waiting for the lock.
fn place(app: &AppHandle, label: &str) {
    if !is_active(app) {
        return;
    }
    let Some(window) = dock_window(app, label) else {
        return;
    };
    let Some(monitor) = monitor_of(app, label) else {
        return log::debug!("No screen for the {label} dock");
    };
    let scale = monitor.scale_factor();
    let screen = monitor_rect(&monitor);
    let dock_settings = settings(app);
    let (mode, icon_size) = (dock_settings.mode, dock_settings.icon_size);
    let handle = window_handle(&window);
    let controller = app.state::<DockController>();
    let (bar_width, interactive, shown, was_reserved) = {
        let docks = controller.docks();
        let Some(state) = docks.get(label) else {
            return;
        };
        (state.bar_width, state.interactive, state.page_ready && !state.stepped_aside, state.reserved_with.is_some())
    };
    let bar_width = bar_width.unwrap_or(DEFAULT_BAR_WIDTH).max(MIN_BAR_WIDTH);

    let mut bottom = screen.3;
    let mut reserved_with = None;
    if mode == DockMode::Reserved {
        let strip_height = (bar_height(icon_size) * scale).round() as i32;
        match platform::reserve_bottom_edge(handle, screen, strip_height) {
            Ok(strip) => {
                bottom = strip.3;
                reserved_with = Some(platform::primary_taskbar_handle());
            }
            Err(error) => log::warn!("{error}"),
        }
    } else if was_reserved {
        platform::release_edge(handle);
    }

    let geometry = DockGeometry::compute(screen, bottom, bar_width, icon_size, scale);
    {
        let mut docks = controller.docks();
        let Some(state) = docks.get_mut(label) else {
            return;
        };
        state.reserved_with = reserved_with;
        state.geometry = Some(geometry);
        state.handle = handle;
    }
    let (left, top, right, bottom) = geometry.window;
    // Position first, then size: the window takes the target monitor's DPI
    // when it moves, and a size set before would be rescaled by it.
    log_failure("place the dock", window.set_position(PhysicalPosition::new(left, top)));
    log_failure("size the dock", window.set_size(PhysicalSize::new((right - left) as u32, (bottom - top) as u32)));
    // The pointer goes through the window except over the dock itself.
    log_failure("set the dock's clicks", window.set_ignore_cursor_events(!interactive));
    if shown {
        show_window(&window);
    }
}

/// Through Tauri, not a raw ShowWindow: the window library keeps its own idea
/// of the visibility and re-applies it (hiding the window) whenever another
/// flag changes, such as the click-through below.
fn show_window(window: &WebviewWindow) {
    if !window.is_visible().unwrap_or(false) {
        log_failure("show the dock", window.show());
    }
}

/// A dock page drew itself: its window can be shown.
pub fn page_ready(app: &AppHandle, label: &str) {
    log::debug!("Dock page ready ({label})");
    if let Some(state) = app.state::<DockController>().docks().get_mut(label) {
        state.page_ready = true;
    }
    place(app, label);
    emit_reveal(app, label);
}

/// Something hid the window while the dock is on (Windows, WebView2): show it again.
fn keep_shown(app: &AppHandle, label: &str) {
    let shown = {
        let controller = app.state::<DockController>();
        let docks = controller.docks();
        docks.get(label).is_some_and(|state| state.page_ready && !state.stepped_aside)
    };
    let Some(window) = dock_window(app, label) else {
        return;
    };
    if shown && !window.is_visible().unwrap_or(true) {
        log::debug!("The {label} dock window was hidden: shown again");
        show_window(&window);
    }
}

fn release_strip(app: &AppHandle, label: &str) {
    let Some(controller) = app.try_state::<DockController>() else {
        return;
    };
    let was_reserved = controller.docks().get_mut(label).is_some_and(|state| state.reserved_with.take().is_some());
    if !was_reserved {
        return;
    }
    if let Some(window) = dock_window(app, label) {
        platform::release_edge(window_handle(&window));
    }
}

fn emit_reveal(app: &AppHandle, label: &str) {
    let revealed = app.state::<DockController>().docks().get(label).is_some_and(|state| state.revealed);
    log_failure("tell the dock it moves", app.emit_to(label, events::REVEAL, revealed));
}

fn set_revealed(app: &AppHandle, label: &str, revealed: bool) {
    {
        let controller = app.state::<DockController>();
        let mut docks = controller.docks();
        let Some(state) = docks.get_mut(label) else {
            return;
        };
        if state.revealed == revealed {
            return;
        }
        state.revealed = revealed;
    }
    log::debug!("Dock {label} {}", if revealed { "comes in" } else { "goes away" });
    if !revealed {
        popover::close(app, true);
        set_interactive(app, label, false);
    }
    emit_reveal(app, label);
}

fn set_interactive(app: &AppHandle, label: &str, interactive: bool) {
    {
        let controller = app.state::<DockController>();
        let mut docks = controller.docks();
        let Some(state) = docks.get_mut(label) else {
            return;
        };
        if state.interactive == interactive {
            return;
        }
        state.interactive = interactive;
    }
    if let Some(window) = dock_window(app, label) {
        log_failure("set the dock's clicks", window.set_ignore_cursor_events(!interactive));
    }
    log_failure("tell the dock it is hovered", app.emit_to(label, events::HOVER, interactive));
}

/// What a dock page shows when it loads (then events keep it current).
pub fn snapshot(app: &AppHandle, label: &str) -> DockSnapshot {
    let controller = app.state::<DockController>();
    let revealed = controller.docks().get(label).is_some_and(|state| state.revealed);
    let apps = controller.shared().apps.clone();
    DockSnapshot { apps, mode: settings(app).mode, revealed }
}

/// A dock page measured its bar's width (logical pixels).
pub fn set_width(app: &AppHandle, label: &str, width: f64) {
    if !width.is_finite() || width <= 0.0 {
        return log::warn!("Ignoring an invalid dock width: {width}");
    }
    {
        let controller = app.state::<DockController>();
        let mut docks = controller.docks();
        let Some(state) = docks.get_mut(label) else {
            return;
        };
        if state.bar_width.is_some_and(|current| (current - width).abs() < 0.5) {
            return;
        }
        state.bar_width = Some(width);
    }
    place(app, label);
}

/// The page moved its icons.
pub fn set_icons(app: &AppHandle, label: &str, icons: Vec<DockIcon>) {
    if let Some(state) = app.state::<DockController>().docks().get_mut(label) {
        state.icons = icons;
    }
}

/// Where a window goes when minimised: its app's icon, in the dock of its own
/// screen. None without one: Windows then animates it as usual. Called by the
/// window effects' thread: nothing here waits for the main one.
pub fn icon_of_window(app: &AppHandle, window: isize) -> Option<IconTarget> {
    let controller = app.state::<DockController>();
    let (id, group) = {
        let shared = controller.shared();
        let entry = shared.apps.iter().find(|entry| entry.windows.iter().any(|known| known.handle == window))?;
        (entry.id.clone(), entry.group.as_ref().map(|group| format!("{}{group}", apps::GROUP_KEY_PREFIX)))
    };
    let screen = platform::window_screen(window)?;
    let docks = controller.docks();
    let (state, geometry) = docks
        .values()
        .filter_map(|state| state.geometry.map(|geometry| (state, geometry)))
        .find(|(_, geometry)| geometry.screen == screen)?;
    let key = group.as_ref().unwrap_or(&id);
    let icon = state.icons.iter().find(|icon| icon.key == *key)?;
    Some(IconTarget { neck: geometry.neck(icon.offset, icon.width, state.revealed), dock: state.handle })
}

/// The taskbar's guard also gives back the windows an effect was moving.
pub fn start_guard(app: &AppHandle) {
    app.state::<Takeover>().ensure_guard();
}

/// A click on an app: brings it forward, or minimises it when it is the one
/// in front (like a taskbar button); a pinned app without windows launches.
pub fn activate(app: &AppHandle, id: &str) {
    let (target, minimize) = {
        let controller = app.state::<DockController>();
        let state = controller.shared();
        let Some(entry) = state.apps.iter().find(|entry| entry.id == id) else {
            return;
        };
        if entry.windows.is_empty() {
            let path = entry.executable.clone();
            drop(state);
            if let Some(path) = path {
                launch(&path);
            }
            return;
        }
        let in_front = entry.windows.iter().find(|window| window.handle == state.active_window && !window.minimized);
        match in_front {
            Some(window) => (window.handle, true),
            None => match entry.windows.first() {
                Some(window) => (window.handle, false),
                None => return,
            },
        }
    };
    if minimize {
        window_effects::minimize(app, target);
    } else {
        window_effects::activate(app, target);
    }
    refresh_apps(app);
}

/// The Start button: L8's Start panel, or Windows' Start menu (a setting).
/// Reads files for the panel: call it off the main thread.
pub fn open_start(app: &AppHandle, label: &str, anchor_x: f64) {
    let dock = settings(app);
    if dock.start_menu == StartMenuKind::Windows {
        if let Err(error) = platform::send_system_shortcut(SystemShortcut::StartMenu) {
            log::warn!("{error}");
        }
        return;
    }
    let already_open =
        popover::current(app).is_some_and(|(entry, menu, _)| entry.is_none() && menu && popover::is_launcher(app));
    // Open: this click closes it. Just closed by this same press: stays closed.
    if already_open {
        popover::close(app, true);
        return;
    }
    if popover::launcher_just_closed(app) {
        return;
    }
    if let Some((x, bottom)) = anchor(app, label, anchor_x) {
        popover::show_launcher(app, x, bottom, launcher_looks(&dock));
    }
}

fn launcher_looks(dock: &DockSettings) -> popover::LauncherLooks {
    popover::LauncherLooks {
        show_phone: dock.start_show_phone,
        backdrop: dock.start_backdrop,
        frosted: matches!(dock.appearance.material, Material::Mica | Material::Acrylic),
    }
}

/// The dock on the screen the user works on (focused window, else pointer).
fn dock_in_use(app: &AppHandle) -> Option<(String, DockGeometry)> {
    let docks: Vec<(String, DockGeometry)> = app
        .state::<DockController>()
        .docks()
        .iter()
        .filter_map(|(label, state)| Some((label.clone(), state.geometry?)))
        .collect();
    let screens: Vec<(String, ScreenRect)> =
        docks.iter().map(|(label, geometry)| (label.clone(), geometry.screen)).collect();
    let focused = platform::window_screen(platform::foreground_window());
    let label = screens::dock_in_use(&screens, focused, platform::cursor_position())?;
    docks.into_iter().find(|(candidate, _)| *candidate == label)
}

/// A volume key changed the volume: the dock the user works on shows its
/// volume bar, coming in for a moment if it hides itself.
fn show_key_volume(app: &AppHandle, state: VolumeState) {
    let Some((label, _)) = dock_in_use(app) else {
        return;
    };
    if settings(app).mode == DockMode::AutoHide {
        if let Some(dock) = app.state::<DockController>().docks().get_mut(&label) {
            dock.held_until = Some(Instant::now() + KEY_VOLUME_HOLD);
        }
        set_revealed(app, &label, true);
    }
    log_failure("show the volume bar", app.emit_to(label.as_str(), events::KEY_VOLUME, state));
}

/// The Windows key alone: opens L8's Start panel on the screen the user works
/// on, or closes it wherever it is open. Reads files: off the main thread.
fn toggle_start_from_key(app: &AppHandle) {
    if popover::is_launcher(app) {
        return popover::close(app, true);
    }
    let Some((label, geometry)) = dock_in_use(app) else {
        return log::debug!("The Windows key was pressed before the dock was ready");
    };
    let (left, top, right, _) = geometry.bar;
    popover::show_launcher(app, (left + right) / 2, top, launcher_looks(&settings(app)));
    // An auto-hidden dock comes in with the panel, as when its Start button
    // was clicked, and stays as long as it is open (see `follow_pointer`).
    // After the panel, never before: alone, it would go away again at once.
    set_revealed(app, &label, true);
}

/// Right-click on the Start button: the Win+X links, right above it.
pub fn show_start_menu(app: &AppHandle, label: &str, anchor_x: f64) {
    if let Some((x, bottom)) = anchor(app, label, anchor_x) {
        popover::show_start_menu(app, x, bottom);
    }
}

pub fn run_start_action(app: &AppHandle, action: StartAction) {
    popover::run_start_action(app, action);
}

/// The desktops button: the list of virtual desktops above it.
pub fn show_desktops(app: &AppHandle, label: &str, anchor_x: f64) {
    if let Some((x, bottom)) = anchor(app, label, anchor_x) {
        popover::show_desktops(app, x, bottom);
    }
}

/// Middle click on an app: a new window of it, as Shift+click does on
/// Windows' taskbar (an app that runs only once just comes forward).
pub fn new_window(app: &AppHandle, id: &str) {
    let Some(entry) = find_app(app, id) else {
        return log::warn!("Middle click on {id}: the dock does not know this app");
    };
    let Some(path) = entry.executable else {
        return log::warn!("Middle click on {}: no executable to launch", entry.name);
    };
    log::debug!("Middle click on {}: launching {path} ({} windows open)", entry.name, entry.windows.len());
    launch(&path);
}

/// A stack's icon was clicked: the folder's latest files open in a fan.
/// Reads the folder: call it off the main thread.
pub fn show_stack(app: &AppHandle, label: &str, index: usize, anchor_x: f64) {
    let Some(stack) = settings(app).stacks.get(index).cloned() else {
        return;
    };
    // A second click closes the fan; the press that just closed it must not reopen it.
    if popover::is_item_open(app, &stack.path) {
        return popover::close(app, true);
    }
    if popover::item_just_closed(app, &stack.path) {
        return;
    }
    let entries = stacks::recent_entries(std::path::Path::new(&stack.path), stacks::STACK_ENTRIES);
    if let Some((x, bottom)) = anchor(app, label, anchor_x) {
        popover::show_stack(app, x, bottom, stack.name, stack.path, entries);
    }
}

/// A file (or the folder) picked in a stack's fan. Only what lies in one of
/// the dock's stacks can be opened this way.
pub fn open_stack_item(app: &AppHandle, path: &str) {
    popover::close(app, false);
    if settings(app).stacks.iter().any(|stack| stacks::is_within(&stack.path, path)) {
        launch(path);
    } else {
        log::warn!("Refused to open {path}: not in a stack of the dock");
    }
}

/// Windows animates each step from one desktop to the next.
const DESKTOP_STEP_DELAY: Duration = Duration::from_millis(140);

/// Goes to the desktop at `index`, one of Windows' own steps at a time.
/// Blocks while Windows animates: call it off the main thread.
fn step_to_desktop(index: usize) -> Result<(), String> {
    let current = platform::virtual_desktops().current;
    let shortcut = if index > current { SystemShortcut::NextDesktop } else { SystemShortcut::PreviousDesktop };
    for _ in 0..index.abs_diff(current) {
        platform::send_system_shortcut(shortcut)?;
        thread::sleep(DESKTOP_STEP_DELAY);
    }
    Ok(())
}

/// Goes to a desktop by its position.
pub fn switch_desktop(app: &AppHandle, index: usize) {
    popover::close(app, false);
    thread::spawn(move || {
        if let Err(error) = step_to_desktop(index) {
            log::warn!("{error}");
        }
    });
}

/// Closes the desktop at `index`: Windows only closes the current one, so it
/// is visited first. Its windows move to the desktop before it. The last
/// desktop is never closed.
pub fn close_desktop(app: &AppHandle, index: usize) {
    popover::close(app, false);
    thread::spawn(move || {
        if platform::virtual_desktops().names.len() < 2 {
            return;
        }
        let outcome =
            step_to_desktop(index).and_then(|()| platform::send_system_shortcut(SystemShortcut::CloseDesktop));
        if let Err(error) = outcome {
            log::warn!("{error}");
        }
    });
}

pub fn new_desktop(app: &AppHandle) {
    popover::close(app, false);
    if let Err(error) = platform::send_system_shortcut(SystemShortcut::NewDesktop) {
        log::warn!("{error}");
    }
}

/// One wheel notch moves the volume by Windows' own keyboard step.
const VOLUME_STEP: f32 = 0.02;
/// A fast spin of a free-wheeling mouse must not jump to 100 % at once.
const MAX_VOLUME_STEPS: i32 = 5;

/// The mouse wheel over the dock (a setting): `steps` notches, up when
/// positive. Returns the new volume for the dock's own volume bar, or None
/// when the setting is off. Core Audio: call it off the main thread.
pub fn change_volume(app: &AppHandle, steps: i32) -> Result<Option<VolumeState>, String> {
    if !settings(app).wheel_volume {
        return Ok(None);
    }
    let steps = steps.clamp(-MAX_VOLUME_STEPS, MAX_VOLUME_STEPS);
    let state = if steps == 0 {
        platform::master_volume()?
    } else {
        platform::change_master_volume(steps as f32 * VOLUME_STEP)?
    };
    Ok(Some(state))
}

/// The apps the user worked in last, for the Start panel.
pub fn recent_apps(app: &AppHandle, limit: usize) -> Vec<RecentApp> {
    let open = app.state::<DockController>().shared().apps.clone();
    app.state::<RecentApps>().list(&open, limit)
}

/// An app of the Start panel's recent row: its window comes forward, or it
/// starts again. Unlike a click in the dock, it never minimises the window.
pub fn open_recent_app(app: &AppHandle, id: &str) {
    popover::close(app, false);
    let window = {
        let controller = app.state::<DockController>();
        let state = controller.shared();
        state
            .apps
            .iter()
            .find(|entry| entry.id == id)
            .and_then(|entry| entry.windows.first())
            .map(|window| window.handle)
    };
    if let Some(window) = window {
        return window_effects::activate(app, window);
    }
    match app.state::<RecentApps>().executable_of(id) {
        Some(executable) => launch(&executable),
        None => log::warn!("Unknown recent app: {id}"),
    }
}

/// Windows' Task View (all windows and desktops).
pub fn open_task_view(app: &AppHandle) {
    popover::close(app, false);
    if let Err(error) = platform::send_system_shortcut(SystemShortcut::TaskView) {
        log::warn!("{error}");
    }
}

fn launch(path: &str) {
    if let Err(error) = platform::shell_open(path, ShellVerb::Open) {
        log::warn!("Cannot launch {path}: {error}");
    }
}

/// Where an icon of a dock is on screen: the horizontal centre of the icon
/// (`anchor_x`, CSS pixels from that dock window's left) and the top of its
/// bar, both in physical pixels, for the popover to sit above it.
fn anchor(app: &AppHandle, label: &str, anchor_x: f64) -> Option<(i32, i32)> {
    let scale = monitor_of(app, label)?.scale_factor();
    let geometry = app.state::<DockController>().docks().get(label)?.geometry?;
    Some((geometry.window.0 + (anchor_x * scale).round() as i32, geometry.bar.1))
}

/// The dock standing on the screen that holds this point (the primary one
/// when none does): which dock a popover belongs to.
fn label_at(app: &AppHandle, x: i32, y: i32) -> String {
    let controller = app.state::<DockController>();
    let docks = controller.docks();
    docks
        .iter()
        .find(|(_, state)| state.geometry.is_some_and(|geometry| geometry.holds(x, y)))
        .map_or_else(|| DOCK_WINDOW_LABEL.to_string(), |(label, _)| label.clone())
}

fn find_app(app: &AppHandle, id: &str) -> Option<DockApp> {
    app.state::<DockController>().shared().apps.iter().find(|entry| entry.id == id).cloned()
}

/// Opens the right-click menu of an app (`id`, with its jump list), or of
/// the dock itself (None). Reads files: call it off the main thread.
pub fn show_context_menu(app: &AppHandle, label: &str, id: Option<&str>, anchor_x: f64) {
    // A second right-click on the same icon closes its menu.
    let key = popover::menu_key(id);
    if popover::is_item_open(app, &key) {
        return popover::close(app, true);
    }
    if popover::item_just_closed(app, &key) {
        return;
    }
    let Some((x, bottom)) = anchor(app, label, anchor_x) else {
        return;
    };
    let entry = id.and_then(|id| find_app(app, id));
    popover::show_menu(app, entry, x, bottom);
}

/// The pointer rests on a running app: its window previews.
pub fn show_previews(app: &AppHandle, label: &str, id: &str, anchor_x: f64) {
    let Some((x, bottom)) = anchor(app, label, anchor_x) else {
        return;
    };
    let apps = app.state::<DockController>().shared().apps.clone();
    // The key of a group gives the previews of all its apps at once.
    let (entry, sources) = match group_of_key(&apps, id) {
        Some((stand_in, members)) => (stand_in, members),
        None => match apps.iter().find(|candidate| candidate.id == id) {
            Some(entry) => (entry.clone(), vec![entry.clone()]),
            None => return,
        },
    };
    let active_window = app.state::<DockController>().shared().active_window;
    let geometry = app.state::<DockController>().docks().get(label).and_then(|state| state.geometry);
    let scale = monitor_of(app, label).map_or(1.0, |monitor| monitor.scale_factor());
    let flat_top = geometry.map(|geometry| geometry.flat_top(scale));
    popover::show_previews(app, entry, sources, active_window, x, bottom, flat_top);
}

/// For the key of a group (`group:<id>`): a stand-in app for its previews, and
/// the group's apps. None for anything else, or a group that is gone.
fn group_of_key(apps: &[DockApp], key: &str) -> Option<(DockApp, Vec<DockApp>)> {
    let group = key.strip_prefix(apps::GROUP_KEY_PREFIX)?;
    let members: Vec<DockApp> = apps.iter().filter(|entry| entry.group.as_deref() == Some(group)).cloned().collect();
    if members.is_empty() {
        return None;
    }
    let stand_in = DockApp {
        id: key.to_string(),
        executable: None,
        name: members.iter().map(|member| member.name.as_str()).collect::<Vec<_>>().join(", "),
        windows: members.iter().flat_map(|member| member.windows.clone()).collect(),
        active: members.iter().any(|member| member.active),
        pinned: true,
        group: Some(group.to_string()),
        gap: None,
        badge: members.iter().fold(0, |sum, member| sum.saturating_add(member.badge)),
        attention: members.iter().any(|member| member.attention),
    };
    Some((stand_in, members))
}

/// A group's icon was clicked: a small dock of its apps stands on the dock.
pub fn show_group(app: &AppHandle, label: &str, group: &str, anchor_x: f64) {
    let key = format!("{}{group}", apps::GROUP_KEY_PREFIX);
    // A second click closes it; the press that just closed it must not reopen it.
    if popover::is_item_open(app, &key) {
        return popover::close(app, true);
    }
    if popover::item_just_closed(app, &key) {
        return;
    }
    let Some((x, bottom)) = anchor(app, label, anchor_x) else {
        return;
    };
    let apps = app.state::<DockController>().shared().apps.clone();
    let members: Vec<DockApp> = apps.iter().filter(|entry| entry.group.as_deref() == Some(group)).cloned().collect();
    if members.len() < 2 {
        return;
    }
    let active_window = app.state::<DockController>().shared().active_window;
    let flat_top = flat_top_of(app, label);
    popover::show_group(app, group, &members, active_window, x, bottom, flat_top);
}

/// The flat part of a dock's top edge, physical px, for what stands on it.
fn flat_top_of(app: &AppHandle, label: &str) -> Option<(i32, i32)> {
    let geometry = app.state::<DockController>().docks().get(label).and_then(|state| state.geometry)?;
    let scale = monitor_of(app, label).map_or(1.0, |monitor| monitor.scale_factor());
    Some(geometry.flat_top(scale))
}

/// The volume bar takes the room: an open group's small dock steps aside.
pub fn suspend_group(app: &AppHandle) {
    popover::suspend_group(app);
}

/// The volume bar is gone: the group's small dock that gave way comes back.
pub fn resume_group(app: &AppHandle) {
    let Some(saved) = popover::take_resume_group(app) else {
        return;
    };
    if saved.stacks {
        let stacks = stacks_of_group(app, &saved.group);
        if stacks.len() >= 2 {
            popover::show_stack_group(app, &saved.group, stacks, saved.anchor_x, saved.bottom, saved.flat_top);
        }
        return;
    }
    let apps = app.state::<DockController>().shared().apps.clone();
    let members: Vec<DockApp> =
        apps.iter().filter(|entry| entry.group.as_deref() == Some(saved.group.as_str())).cloned().collect();
    if members.len() < 2 {
        return;
    }
    let active_window = app.state::<DockController>().shared().active_window;
    popover::show_group(app, &saved.group, &members, active_window, saved.anchor_x, saved.bottom, saved.flat_top);
}

/// The stacks of a group, in their order.
fn stacks_of_group(app: &AppHandle, group: &str) -> Vec<crate::settings::StackFolder> {
    settings(app).stacks.into_iter().filter(|stack| stack.group.as_deref() == Some(group)).collect()
}

/// A group of stacks' icon was clicked: a small dock of its folders.
pub fn show_stack_group(app: &AppHandle, label: &str, group: &str, anchor_x: f64) {
    let key = format!("{}{group}", stacks::STACK_GROUP_PREFIX);
    if popover::is_item_open(app, &key) {
        return popover::close(app, true);
    }
    if popover::item_just_closed(app, &key) {
        return;
    }
    let stacks = stacks_of_group(app, group);
    if stacks.len() < 2 {
        return;
    }
    let Some((x, bottom)) = anchor(app, label, anchor_x) else {
        return;
    };
    let flat_top = flat_top_of(app, label);
    popover::show_stack_group(app, group, stacks, x, bottom, flat_top);
}

/// Changes the stacks through the settings, like any other change.
fn update_stacks(app: &AppHandle, change: impl FnOnce(&mut Vec<crate::settings::StackFolder>)) {
    let mut next = app.state::<SettingsStore>().get();
    change(&mut next.dock.stacks);
    if let Err(error) = settings_sync::apply(app, next) {
        log::warn!("Cannot save the dock's stacks: {error}");
    }
}

/// The stacks were put in a new order by dragging one (`keys`: `stack:<folder>` or `stackgroup:<id>`).
pub fn set_stack_order(app: &AppHandle, keys: &[String]) {
    update_stacks(app, |stacks| *stacks = stacks::apply_stack_order(stacks, keys));
}

/// A stack was dropped on another one, or on a group of stacks.
pub fn group_stacks(app: &AppHandle, source: &str, target: &str) {
    let most = usize::from(settings(app).group_size);
    let Some(source) = source.strip_prefix(stacks::STACK_KEY_PREFIX) else {
        return;
    };
    update_stacks(app, |all| {
        stacks::group_stacks(all, source, target, most);
    });
}

/// The latest files of one of the dock's stacks (nothing for a folder that is not one).
pub fn stack_entries(app: &AppHandle, path: &str) -> Vec<stacks::StackEntry> {
    if !settings(app).stacks.iter().any(|stack| stack.path == path) {
        return Vec::new();
    }
    stacks::recent_entries(std::path::Path::new(path), stacks::STACK_ENTRIES)
}

/// What a folder of a group of stacks offers on right-click.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StackAction {
    OpenFolder,
    RemoveFromGroup,
    RemoveStack,
}

/// An entry of that menu, for the folder `path` (one of the dock's stacks).
pub fn stack_action(app: &AppHandle, path: &str, action: StackAction) {
    if !settings(app).stacks.iter().any(|stack| stack.path == path) {
        return;
    }
    popover::close(app, false);
    match action {
        StackAction::OpenFolder => launch(path),
        StackAction::RemoveFromGroup => update_stacks(app, |stacks| {
            stacks::leave_stack_group(stacks, path);
        }),
        StackAction::RemoveStack => update_stacks(app, |stacks| stacks.retain(|stack| stack.path != path)),
    }
}

/// An app of a group's small dock was right-clicked: its own menu (the same
/// as when it is pinned on its own) takes the small dock's place. Reads the
/// app's jump list: call it off the main thread.
pub fn show_member_menu(app: &AppHandle, id: &str) {
    let Some(entry) = find_app(app, id) else {
        return;
    };
    // Inside the group's small dock, which stays; on its own if the group is gone.
    if popover::show_member_menu(app, entry.clone()) {
        return;
    }
    if let Some((x, bottom)) = popover::current_anchor(app) {
        popover::show_menu(app, Some(entry), x, bottom);
    }
}

/// The menu inside a group's small dock was put away.
pub fn hide_member_menu(app: &AppHandle) {
    popover::hide_member_menu(app);
}

/// The name of an icon, floating above it. The page asks for it when the
/// pointer rests on an icon with no previews to name it.
pub fn show_label(app: &AppHandle, label: &str, text: String, anchor_x: f64) {
    let Some((x, bottom)) = anchor(app, label, anchor_x) else {
        return;
    };
    // Just above a hovered icon, grown and risen: the name never covers the icon it names.
    let scale = monitor_of(app, label).map_or(1.0, |monitor| monitor.scale_factor());
    popover::show_label(app, x, bottom - (LABEL_RISE * scale).round() as i32, text);
}

/// How far above the bar's top a floating name stands (logical px): above a
/// hovered icon, which rises and grows on hover.
const LABEL_RISE: f64 = 22.0;

/// The pointer left the icon: its floating name goes.
pub fn hide_label(app: &AppHandle) {
    popover::hide_label(app);
}

/// Right-click on a stack (`id` is its folder) or a group (its id): the menu
/// of what can be done with it.
pub fn show_item_menu(app: &AppHandle, label: &str, kind: &str, id: &str, anchor_x: f64) {
    use popover::{ItemAction, ItemTarget};
    let Some((x, bottom)) = anchor(app, label, anchor_x) else {
        return;
    };
    let (target, title, entries) = match kind {
        "stack" if toggled(app, &popover::item_menu_key(&ItemTarget::Stack { path: id.to_string() })) => return,
        "stack" => {
            let name = settings(app).stacks.iter().find(|stack| stack.path == id).map(|stack| stack.name.clone());
            let Some(name) = name else { return };
            (ItemTarget::Stack { path: id.to_string() }, name, vec![ItemAction::OpenFolder, ItemAction::RemoveStack])
        }
        "group" if toggled(app, &popover::item_menu_key(&ItemTarget::Group { id: id.to_string() })) => return,
        "stackgroup" if toggled(app, &popover::item_menu_key(&ItemTarget::StackGroup { id: id.to_string() })) => return,
        "stackgroup" => {
            let names: Vec<String> = stacks_of_group(app, id).into_iter().map(|stack| stack.name).collect();
            if names.is_empty() {
                return;
            }
            (ItemTarget::StackGroup { id: id.to_string() }, names.join(", "), vec![ItemAction::Ungroup])
        }
        "group" => {
            let apps = app.state::<DockController>().shared().apps.clone();
            let members: Vec<&DockApp> = apps.iter().filter(|entry| entry.group.as_deref() == Some(id)).collect();
            let Some(last) = members.last() else { return };
            let names: Vec<&str> = members.iter().map(|entry| entry.name.as_str()).collect();
            // The gap after a group is the one its last app carries.
            let mut entries = vec![ItemAction::Ungroup];
            match last.gap {
                None => entries.extend([ItemAction::AddSeparator, ItemAction::AddSpace]),
                Some(_) => entries.push(ItemAction::RemoveGap),
            }
            (ItemTarget::Group { id: id.to_string() }, names.join(", "), entries)
        }
        _ => return,
    };
    popover::show_item_menu(app, x, bottom, target, title, entries);
}

/// A second right-click on an icon whose menu is open closes it: true when
/// that happened (or the press just closed it), and nothing is to open.
fn toggled(app: &AppHandle, key: &str) -> bool {
    if popover::is_item_open(app, key) {
        popover::close(app, true);
        return true;
    }
    popover::item_just_closed(app, key)
}

/// An entry of a stack's, a group's or a group app's menu.
pub fn item_action(app: &AppHandle, action: popover::ItemAction) {
    use popover::{ItemAction, ItemTarget};
    let target = popover::current_item_target(app);
    popover::close(app, false);
    match (action, target) {
        (ItemAction::OpenFolder, Some(ItemTarget::Stack { path })) => {
            if settings(app).stacks.iter().any(|stack| stack.path == path) {
                launch(&path);
            }
        }
        (ItemAction::RemoveStack, Some(ItemTarget::Stack { path })) => {
            let mut next = app.state::<SettingsStore>().get();
            next.dock.stacks.retain(|stack| stack.path != path);
            if let Err(error) = settings_sync::apply(app, next) {
                log::warn!("Cannot remove the stack: {error}");
            }
        }
        (ItemAction::Ungroup, Some(ItemTarget::Group { id })) => update_pins(app, |pinned| {
            apps::ungroup(pinned, &id);
        }),
        (ItemAction::Ungroup, Some(ItemTarget::StackGroup { id })) => update_stacks(app, |stacks| {
            stacks::ungroup_stacks(stacks, &id);
        }),
        (ItemAction::AddSeparator, Some(ItemTarget::Group { id })) => update_pins(app, |pinned| {
            apps::set_group_gap(pinned, &id, Some(Gap::Line));
        }),
        (ItemAction::AddSpace, Some(ItemTarget::Group { id })) => update_pins(app, |pinned| {
            apps::set_group_gap(pinned, &id, Some(Gap::Space));
        }),
        (ItemAction::RemoveGap, Some(ItemTarget::Group { id })) => update_pins(app, |pinned| {
            apps::set_group_gap(pinned, &id, None);
        }),
        _ => {}
    }
}

/// The pointer is on a part of the dock without previews (an app with no
/// window, a button, a gap), or the volume bar takes the room.
pub fn hide_previews(app: &AppHandle) {
    popover::hide_previews(app);
}

pub fn popover_ready(app: &AppHandle) {
    popover::page_ready(app);
}

pub fn popover_layout(
    app: &AppHandle,
    generation: u64,
    width: f64,
    height: f64,
    slots: Vec<PreviewSlot>,
    float_width: Option<f64>,
) {
    popover::layout(app, generation, width, height, slots, float_width);
}

pub fn close_popover(app: &AppHandle, restore_focus: bool) {
    popover::close(app, restore_focus);
}

pub fn launch_jump_item(app: &AppHandle, category: usize, item: usize) {
    popover::launch_jump_item(app, category, item);
}

/// A window picked in the previews: brought forward, or closed.
pub fn preview_window_action(app: &AppHandle, handle: isize, close: bool) {
    if close {
        platform::close_window(handle);
    } else {
        popover::close(app, false);
        window_effects::activate(app, handle);
    }
    refresh_apps(app);
}

/// An entry of the popover's menu, applied to the app it was opened on.
pub fn menu_action(app: &AppHandle, action: MenuAction) {
    let entry = popover::current(app).and_then(|(entry, _, _)| entry);
    popover::close(app, false);
    if action == MenuAction::Settings {
        settings_window::open_section(app, SettingsSection::Dock);
        return;
    }
    let Some(entry) = entry else { return };
    match action {
        MenuAction::Open | MenuAction::NewWindow => {
            if let Some(path) = &entry.executable {
                launch(path);
            }
        }
        MenuAction::Pin => update_pins(app, |pinned| {
            if let Some(path) = &entry.executable {
                pinned.push(PinnedApp::new(path.clone(), entry.name.clone()));
            }
        }),
        MenuAction::Unpin => update_pins(app, |pinned| pinned.retain(|pin| apps::executable_id(&pin.path) != entry.id)),
        MenuAction::RemoveFromGroup => update_pins(app, |pinned| {
            apps::leave_group(pinned, &entry.id);
        }),
        MenuAction::AddSeparator => update_pins(app, |pinned| {
            apps::set_gap(pinned, &entry.id, Some(Gap::Line));
        }),
        MenuAction::AddSpace => update_pins(app, |pinned| {
            apps::set_gap(pinned, &entry.id, Some(Gap::Space));
        }),
        MenuAction::RemoveGap => update_pins(app, |pinned| {
            apps::set_gap(pinned, &entry.id, None);
        }),
        MenuAction::Reveal => {
            if let Some(path) = &entry.executable {
                if let Err(error) = platform::reveal_in_file_manager(path) {
                    log::warn!("Cannot show {path}: {error}");
                }
            }
        }
        MenuAction::Close => entry.windows.iter().for_each(|window| platform::close_window(window.handle)),
        MenuAction::Settings => {}
    }
}

/// The pins of the apps the dock knows by these ids, for those not pinned yet.
fn newcomers_of<'a>(app: &AppHandle, ids: impl Iterator<Item = &'a str>) -> HashMap<String, PinnedApp> {
    ids.filter(|id| !id.starts_with(apps::GROUP_KEY_PREFIX))
        .filter_map(|id| {
            let entry = find_app(app, id)?;
            Some((id.to_string(), PinnedApp::new(entry.executable?, entry.name)))
        })
        .collect()
}

/// The row was put in a new order by dragging an icon: `keys` are its items
/// (an app id, or `group:<id>`), the first `pinned_count` of them pinned.
pub fn set_order(app: &AppHandle, keys: &[String], pinned_count: usize) {
    let newcomers = newcomers_of(app, keys.iter().take(pinned_count).map(String::as_str));
    update_pins(app, |pinned| {
        *pinned = apps::apply_order(pinned, keys, pinned_count, &newcomers);
    });
}

/// An icon was dropped on another (or on a group): they become one group.
pub fn group_apps(app: &AppHandle, source: &str, target: &str) {
    let newcomers = newcomers_of(app, [source, target].into_iter());
    let most = usize::from(settings(app).group_size);
    update_pins(app, |pinned| {
        apps::group_pins(pinned, source, target, &newcomers, most);
    });
}

/// Pinning goes through the settings like any other change (saved, and
/// Settings shows it at once).
fn update_pins(app: &AppHandle, change: impl FnOnce(&mut Vec<PinnedApp>)) {
    let mut next = app.state::<SettingsStore>().get();
    change(&mut next.dock.pinned);
    if let Err(error) = settings_sync::apply(app, next) {
        log::warn!("Cannot save the dock's apps: {error}");
    }
}

/// The dock settings changed: turning it on or off, switching its mode or
/// the screens it stands on takes or gives the taskbar back and places the
/// docks again; anything else just redraws the dock.
pub fn settings_changed(app: &AppHandle, previous: &DockSettings) {
    let current = settings(app);
    if current.enabled != previous.enabled
        || current.mode != previous.mode
        || current.all_screens != previous.all_screens
        || current.icon_size != previous.icon_size
    {
        return sync(app);
    }
    windows_key::sync(app, &current);
    volume_keys::sync(app, &current);
    if current.pinned != previous.pinned {
        refresh_apps(app);
    }
}

/// Pinned apps whose update moved them to a new folder point there again,
/// rather than at an executable that is gone (see `moved_apps`).
fn follow_moved_pins(app: &AppHandle) {
    let exists = |path: &std::path::Path| path.exists();
    let folders_in = |parent: &std::path::Path| -> Vec<String> {
        std::fs::read_dir(parent)
            .map(|entries| {
                entries
                    .flatten()
                    .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
                    .map(|entry| entry.file_name().to_string_lossy().into_owned())
                    .collect()
            })
            .unwrap_or_default()
    };
    let lookups =
        moved_apps::Lookups { package_location: &platform::package_location, folders_in: &folders_in, exists: &exists };
    let moves: Vec<(String, String)> = settings(app)
        .pinned
        .iter()
        .filter_map(|pin| Some((pin.path.clone(), moved_apps::moved_to(&pin.path, &lookups)?)))
        .collect();
    if moves.is_empty() {
        return;
    }
    for (from, to) in &moves {
        log::info!("A pinned app moved with an update: {from} -> {to}");
    }
    update_pins(app, |pinned| {
        for pin in pinned.iter_mut() {
            if let Some((_, to)) = moves.iter().find(|(from, _)| *from == pin.path) {
                pin.path.clone_from(to);
            }
        }
    });
}

/// Reads the open windows and tells the pages when the dock's apps changed.
fn refresh_apps(app: &AppHandle) {
    let own_process = std::process::id();
    // L8 Toolkit's own Settings window is an app window like any other.
    let own_shown: Vec<isize> = app
        .get_webview_window(crate::settings_window::SETTINGS_WINDOW_LABEL)
        .and_then(|window| window.hwnd().ok())
        .map(|hwnd| hwnd.0 as isize)
        .into_iter()
        .collect();
    let windows = platform::list_app_windows(own_process, &own_shown);
    let foreground = platform::foreground_window();
    let pinned = settings(app).pinned;
    let own_id = own_app_id();
    let (changed, in_use) = {
        let controller = app.state::<DockController>();
        let mut state = controller.shared();
        // Our own windows (the dock, the notch, Settings) keep the app that
        // was in front; anything else outside the dock (the desktop, the
        // Start menu) means no app is.
        if platform::window_process(foreground) != own_process || own_shown.contains(&foreground) {
            state.active_window = if windows.iter().any(|window| window.handle == foreground) { foreground } else { 0 };
        }
        let mut running = apps::group_windows(&windows, state.active_window, &state.order);
        name_own_entry(app, &mut running);
        let in_use = running.iter().find(|entry| entry.active && Some(&entry.id) != own_id.as_ref()).cloned();
        state.order = running.iter().map(|entry| entry.id.clone()).collect();
        let apps = apps::dock_entries(&pinned, running);
        let changed = apps != state.apps;
        state.apps = apps;
        (changed.then(|| state.apps.clone()), in_use)
    };
    if let Some(entry) = in_use {
        app.state::<RecentApps>().used(&entry);
    }
    if let Some(apps) = changed {
        let active_window = app.state::<DockController>().shared().active_window;
        popover::sync_previews(app, &apps, active_window);
        emit_to_docks(app, "update the dock's apps", events::APPS, apps);
    }
}

/// L8 Toolkit's own id among the apps.
fn own_app_id() -> Option<String> {
    std::env::current_exe().ok().map(|path| apps::executable_id(&path.to_string_lossy()))
}

/// L8 Toolkit's own entry (its Settings window) shows the product's name,
/// not its executable's ("l8-tools-kits").
fn name_own_entry(app: &AppHandle, running: &mut [DockApp]) {
    let Some(own_id) = own_app_id() else {
        return;
    };
    let product = app.config().product_name.clone().unwrap_or_else(|| app.package_info().name.clone());
    running.iter_mut().filter(|entry| entry.id == own_id).for_each(|entry| entry.name = product.clone());
}

/// Fullscreen apps (games, videos) get the whole screen they are on, as with
/// the taskbar: only the dock of that screen steps aside.
fn sync_fullscreen(app: &AppHandle, label: &str, fullscreen: Option<ScreenRect>) {
    let changed = {
        let controller = app.state::<DockController>();
        let mut docks = controller.docks();
        let Some(state) = docks.get_mut(label) else {
            return;
        };
        let covered = fullscreen.is_some_and(|screen| state.geometry.is_some_and(|geometry| geometry.screen == screen));
        let changed = state.stepped_aside != covered;
        state.stepped_aside = covered;
        changed.then_some(covered)
    };
    let Some(covered) = changed else {
        return;
    };
    log::debug!("Dock {label} {} a fullscreen app", if covered { "steps aside for" } else { "comes back after" });
    let Some(window) = dock_window(app, label) else {
        return;
    };
    if covered {
        set_interactive(app, label, false);
        log_failure("hide the dock for a fullscreen app", window.hide());
    } else {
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

/// How long the pointer has been where it matters, for one dock.
#[derive(Default)]
struct PointerDwells {
    at_edge: Dwell,
    away: Dwell,
    previews_away: Dwell,
    /// Folders dragged in from a file manager (see `stack_drop`).
    drop: stack_drop::DropWatch,
}

/// One pass of the pointer logic for one dock: auto-hide reveal and hide, and
/// whether its window takes the pointer.
fn follow_pointer(app: &AppHandle, label: &str, dwells: &mut PointerDwells) {
    let (geometry, revealed, interactive, stepped_aside, held) = {
        let controller = app.state::<DockController>();
        let docks = controller.docks();
        let Some(state) = docks.get(label) else {
            return;
        };
        let held = state.held_until.is_some_and(|until| Instant::now() < until);
        (state.geometry, state.revealed, state.interactive, state.stepped_aside, held)
    };
    let (Some(geometry), Some((x, y))) = (geometry, platform::cursor_position()) else {
        return;
    };
    if stepped_aside {
        return;
    }
    let button_down = platform::left_button_down();
    let over = geometry.is_over_dock(x, y, interactive);
    let dock = settings(app);
    // Room for one more stack: folders dragged in can be dropped.
    if dock.stacks.len() < crate::settings::DOCK_MAX_STACKS {
        stack_drop::follow(app, label, &geometry, revealed, (x, y), button_down, &mut dwells.drop);
    }
    // A popover belongs to the dock whose screen it stands on: only that one
    // is kept in by it, and only that one closes the previews.
    let popover = popover::current(app).filter(|_| popover::anchored_on(app, |ax, ay| geometry.holds(ax, ay)));
    // An open popover keeps the dock in; previews follow the pointer.
    let over_popover = popover
        .as_ref()
        .and_then(|(_, _, rect)| *rect)
        .is_some_and(|(left, top, right, bottom)| x >= left && x < right && y >= top && y < bottom);
    if let Some((_, false, _)) = popover {
        if dwells.previews_away.update(!over && !over_popover && !button_down) >= PREVIEWS_LEAVE_TICKS {
            dwells.previews_away.0 = 0;
            popover::close(app, false);
        }
    }
    // The previews stand on the dock, under it in the z-order (its grown
    // icons stay in front): above the bar, over the previews, the pointer
    // goes to them, not to the dock's room for grown icons.
    let menu_open = popover.as_ref().is_some_and(|(_, menu, _)| *menu);
    let previews_open = popover.as_ref().is_some_and(|(_, menu, _)| !*menu);
    // What stands on the dock (previews, a group's small dock) lies under the
    // dock's window, which is drawn above it: over it, the dock must let the
    // pointer through, menu or not.
    let stands_open = popover.is_some() && popover::stands_on_dock_open(app);
    let in_previews = (previews_open || stands_open) && over_popover && y < geometry.bar.1;
    let takes_pointer = (over || menu_open) && !in_previews;
    let over = over || (popover.is_some() && over_popover) || menu_open;
    let hide_delay_ticks = (dock.animation.hide_delay_ms / TICK.as_millis() as u32).max(1);

    if dock.mode == DockMode::AutoHide {
        if revealed {
            // It stays while the pointer is on it or still against the bottom
            // edge (sliding toward it), and while a button is held (a drag).
            let near = over || held || geometry.is_at_bottom_edge(x, y);
            if dwells.away.update(!near && !button_down) >= hide_delay_ticks {
                dwells.away.0 = 0;
                set_revealed(app, label, false);
                return;
            }
        } else {
            let arrived = geometry.is_at_bottom_edge(x, y) && !button_down;
            if dwells.at_edge.update(arrived) >= REVEAL_DWELL_TICKS {
                dwells.at_edge.0 = 0;
                set_revealed(app, label, true);
            }
            return;
        }
    }
    // Keep the pointer while a button is held on the dock (a press, a drag).
    if takes_pointer != interactive && !(interactive && button_down) {
        set_interactive(app, label, takes_pointer && revealed);
    }
}

/// What tells that screens were plugged in or out, or moved: each one's area
/// and the primary one's.
fn screens_signature(app: &AppHandle) -> Vec<ScreenRect> {
    let mut signature: Vec<ScreenRect> =
        app.available_monitors().unwrap_or_default().iter().map(monitor_rect).collect();
    signature.sort_unstable();
    signature.extend(app.primary_monitor().ok().flatten().map(|monitor| monitor_rect(&monitor)));
    signature
}

/// Polls the pointer, Explorer's taskbar, the screens and the open windows.
/// Cheap: a few system calls per tick, and nothing at all while the dock is off.
fn start_watcher(app: AppHandle) {
    // Windows asking for attention put a dot on their app's icon.
    platform::start_flash_watch();
    let spawned = thread::Builder::new().name("dock-watch".into()).spawn(move || {
        let mut tick = 0u32;
        let mut dwells: HashMap<String, PointerDwells> = HashMap::new();
        let mut known_screens: Option<Vec<ScreenRect>> = None;
        loop {
            thread::sleep(TICK);
            tick = tick.wrapping_add(1);
            if !is_active(&app) {
                known_screens = None;
                continue;
            }
            if tick.is_multiple_of(SCREENS_CHECK_EVERY_TICKS) {
                let signature = screens_signature(&app);
                // The first reading only records the screens: nothing changed yet.
                if known_screens.as_ref().is_some_and(|known| *known != signature) {
                    log::info!("The screens changed: placing the docks again");
                    reconcile(&app, false);
                }
                known_screens = Some(signature);
            }
            let labels = dock_labels(&app);
            if tick.is_multiple_of(TASKBAR_CHECK_EVERY_TICKS) {
                let taskbar = platform::primary_taskbar_handle();
                let fullscreen = platform::fullscreen_foreground_rect(0);
                if app.state::<Takeover>().enforce() {
                    log::debug!("Explorer rebuilt its taskbar: erased again");
                }
                for label in &labels {
                    let restarted = {
                        let controller = app.state::<DockController>();
                        let docks = controller.docks();
                        docks.get(label).and_then(|state| state.reserved_with).is_some_and(|handle| handle != taskbar)
                    };
                    if restarted {
                        log::info!("Explorer restarted: reserving the {label} dock's strip again");
                        place(&app, label);
                    }
                    sync_fullscreen(&app, label, fullscreen);
                    keep_shown(&app, label);
                }
            }
            if tick == 1 || tick.is_multiple_of(PINS_CHECK_EVERY_TICKS) {
                follow_moved_pins(&app);
            }
            if tick.is_multiple_of(APPS_REFRESH_EVERY_TICKS) {
                refresh_apps(&app);
            }
            dwells.retain(|label, _| labels.contains(label));
            for label in &labels {
                follow_pointer(&app, label, dwells.entry(label.clone()).or_default());
            }
        }
    });
    if let Err(error) = spawned {
        log::error!("Cannot start the dock watcher: {error}");
    }
}
