//! L8's dock (prototype): replaces the Windows taskbar while enabled.
//!
//! The dock is a transparent always-on-top window at the bottom of the
//! primary monitor. Rust owns everything Windows-related: the taskbar
//! takeover (see `takeover`), the reserved strip, the auto-hide reveal, which
//! part of the window takes the pointer, and the list of open windows; the
//! page only draws them.

mod apps;
mod geometry;
mod jump_list;
mod menu;
mod popover;
mod start_menu;
mod takeover;

use std::path::PathBuf;
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use serde::Serialize;
use tauri::{
    AppHandle, Emitter, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

pub use apps::DockApp;
use geometry::{DockGeometry, BAR_HEIGHT, WINDOW_HEIGHT};
pub use menu::MenuAction;
pub use popover::{PreviewSlot, POPOVER_WINDOW_LABEL};
pub use start_menu::StartAction;
use takeover::Takeover;
pub use takeover::run_guard_if_requested as run_taskbar_guard_if_requested;

use crate::notch;
use crate::platform::{self, ScreenRect, ShellVerb, SystemShortcut, VolumeState};
use crate::settings::{DockMode, DockSettings, Material, PinnedApp, SettingsStore, StartMenuKind};
use crate::settings_sync;
use crate::settings_window::{self, SettingsSection};

pub const DOCK_WINDOW_LABEL: &str = "dock";

pub mod events {
    /// The apps shown in the dock changed.
    pub const APPS: &str = "dock:apps";
    /// The auto-hidden dock comes in (true) or goes away (false).
    pub const REVEAL: &str = "dock:reveal";
    /// The pointer came onto the dock (true) or left it (false).
    pub const HOVER: &str = "dock:hover";
    /// Window previews stand on the dock (true) or are gone (false): one
    /// piece with it, the dock drops its rim light and shadow meanwhile.
    pub const PREVIEWS: &str = "dock:previews";
}

/// Bar width used until the page reports the one its content needs.
const DEFAULT_BAR_WIDTH: f64 = 420.0;
const MIN_BAR_WIDTH: f64 = 120.0;

const TICK: Duration = Duration::from_millis(50);
/// The open windows are read every 300 ms (one cheap enumeration).
const APPS_REFRESH_EVERY_TICKS: u32 = 6;
/// Previews close ~250 ms after the pointer left both them and the dock.
const PREVIEWS_LEAVE_TICKS: u32 = 5;
/// Explorer is checked every 100 ms for a taskbar it rebuilt (two cheap queries).
const TASKBAR_CHECK_EVERY_TICKS: u32 = 2;
/// ~100 ms against the bottom edge before the auto-hidden dock comes in.
const REVEAL_DWELL_TICKS: u32 = 2;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DockSnapshot {
    pub apps: Vec<DockApp>,
    pub mode: DockMode,
    pub revealed: bool,
}

#[derive(Default)]
struct DockState {
    /// Logical bar width the page asked for.
    bar_width: Option<f64>,
    apps: Vec<DockApp>,
    /// App ids in dock order, kept across refreshes.
    order: Vec<String>,
    /// The last window of another app that had the focus (clicking the dock
    /// gives it the focus, which must not change what is "active").
    active_window: isize,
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
}

#[derive(Default)]
pub struct DockController {
    state: Mutex<DockState>,
}

impl DockController {
    fn state(&self) -> std::sync::MutexGuard<'_, DockState> {
        self.state.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

fn settings(app: &AppHandle) -> DockSettings {
    app.state::<SettingsStore>().read(|settings| settings.dock.clone())
}

fn dock_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(DOCK_WINDOW_LABEL)
}

fn window_handle(window: &WebviewWindow) -> isize {
    #[cfg(windows)]
    if let Ok(hwnd) = window.hwnd() {
        return hwnd.0 as isize;
    }
    0
}

fn is_active(app: &AppHandle) -> bool {
    app.try_state::<Takeover>().is_some_and(|takeover| takeover.is_held())
}

fn log_failure<T, E: std::fmt::Display>(action: &str, outcome: Result<T, E>) {
    if let Err(error) = outcome {
        log::warn!("Cannot {action}: {error}");
    }
}

/// Gives the taskbar back if a previous run died holding it, then applies
/// the settings. Called once at startup.
pub fn initialize(app: &AppHandle, data_dir: PathBuf) {
    let takeover = Takeover::new(data_dir);
    takeover.recover();
    takeover::install_panic_restore();
    app.manage(takeover);
    app.manage(DockController::default());
    app.manage(popover::PopoverController::default());
    start_watcher(app.clone());
    sync(app);
}

/// Applies the dock settings: takes the taskbar's place or gives it back.
pub fn sync(app: &AppHandle) {
    let dock = settings(app);
    let takeover = app.state::<Takeover>();
    if !dock.enabled {
        release_strip(app);
        takeover.give_back();
        if let Some(window) = dock_window(app) {
            log_failure("hide the dock", window.hide());
        }
        return;
    }
    takeover.take();
    {
        let controller = app.state::<DockController>();
        let mut state = controller.state();
        // Fixed: always in. Auto-hide: starts away, the bottom edge calls it.
        state.revealed = dock.mode == DockMode::Reserved;
        state.interactive = false;
    }
    match dock_window(app) {
        Some(_) => {
            place(app);
            emit_reveal(app);
        }
        None => create_window(app),
    }
}

/// Gives everything back before the app exits.
pub fn shutdown(app: &AppHandle) {
    if app.try_state::<Takeover>().is_none() {
        return;
    }
    release_strip(app);
    app.state::<Takeover>().give_back();
}

fn create_window(app: &AppHandle) {
    // Window creation must not block the event loop: do it from a worker.
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let created = WebviewWindowBuilder::new(&app, DOCK_WINDOW_LABEL, WebviewUrl::App("index.html".into()))
            .title("L8 Dock")
            .inner_size(DEFAULT_BAR_WIDTH, WINDOW_HEIGHT)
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
            Ok(_) => {
                popover::create_window(&app);
                place(&app);
                emit_reveal(&app);
            }
            Err(error) => log::error!("Cannot create the dock window: {error}"),
        }
    });
}

fn monitor_rect(monitor: &Monitor) -> ScreenRect {
    let position = monitor.position();
    let size = monitor.size();
    (position.x, position.y, position.x + size.width as i32, position.y + size.height as i32)
}

/// Sizes and places the dock at the bottom of the primary monitor, reserving
/// its strip in the fixed mode. Window calls happen outside the state lock:
/// they wait for the main thread, which may itself be waiting for the lock.
fn place(app: &AppHandle) {
    if !is_active(app) {
        return;
    }
    let Some(window) = dock_window(app) else {
        return;
    };
    let monitor = match app.primary_monitor() {
        Ok(Some(monitor)) => monitor,
        Ok(None) => return log::warn!("No primary monitor for the dock"),
        Err(error) => return log::warn!("Cannot read the primary monitor: {error}"),
    };
    let scale = monitor.scale_factor();
    let screen = monitor_rect(&monitor);
    let mode = settings(app).mode;
    let handle = window_handle(&window);
    let controller = app.state::<DockController>();
    let (bar_width, interactive, shown, was_reserved) = {
        let state = controller.state();
        (state.bar_width, state.interactive, state.page_ready && !state.stepped_aside, state.reserved_with.is_some())
    };
    let bar_width = bar_width.unwrap_or(DEFAULT_BAR_WIDTH).max(MIN_BAR_WIDTH);

    let mut bottom = screen.3;
    let mut reserved_with = None;
    if mode == DockMode::Reserved {
        let bar_height = (BAR_HEIGHT * scale).round() as i32;
        match platform::reserve_bottom_edge(handle, screen, bar_height) {
            Ok(strip) => {
                bottom = strip.3;
                reserved_with = Some(platform::primary_taskbar_handle());
            }
            Err(error) => log::warn!("{error}"),
        }
    } else if was_reserved {
        platform::release_edge(handle);
    }

    let geometry = DockGeometry::compute(screen, bottom, bar_width, scale);
    {
        let mut state = controller.state();
        state.reserved_with = reserved_with;
        state.geometry = Some(geometry);
    }
    let (left, top, right, bottom) = geometry.window;
    log_failure("size the dock", window.set_size(PhysicalSize::new((right - left) as u32, (bottom - top) as u32)));
    log_failure("place the dock", window.set_position(PhysicalPosition::new(left, top)));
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

/// The page drew itself: the window can be shown.
pub fn page_ready(app: &AppHandle) {
    log::debug!("Dock page ready");
    app.state::<DockController>().state().page_ready = true;
    place(app);
    emit_reveal(app);
}

/// Something hid the window while the dock is on (Windows, WebView2): show it again.
fn keep_shown(app: &AppHandle) {
    let shown = {
        let controller = app.state::<DockController>();
        let state = controller.state();
        state.page_ready && !state.stepped_aside
    };
    let Some(window) = dock_window(app) else {
        return;
    };
    if shown && !window.is_visible().unwrap_or(true) {
        log::debug!("The dock window was hidden: shown again");
        show_window(&window);
    }
}

fn release_strip(app: &AppHandle) {
    let Some(controller) = app.try_state::<DockController>() else {
        return;
    };
    if controller.state().reserved_with.take().is_none() {
        return;
    }
    if let Some(window) = dock_window(app) {
        platform::release_edge(window_handle(&window));
    }
}

fn emit_reveal(app: &AppHandle) {
    let revealed = app.state::<DockController>().state().revealed;
    log_failure("tell the dock it moves", app.emit_to(DOCK_WINDOW_LABEL, events::REVEAL, revealed));
}

fn set_revealed(app: &AppHandle, revealed: bool) {
    {
        let controller = app.state::<DockController>();
        let mut state = controller.state();
        if state.revealed == revealed {
            return;
        }
        state.revealed = revealed;
    }
    log::debug!("Dock {}", if revealed { "comes in" } else { "goes away" });
    if !revealed {
        popover::close(app, true);
        set_interactive(app, false);
    }
    emit_reveal(app);
}

fn set_interactive(app: &AppHandle, interactive: bool) {
    {
        let controller = app.state::<DockController>();
        let mut state = controller.state();
        if state.interactive == interactive {
            return;
        }
        state.interactive = interactive;
    }
    if let Some(window) = dock_window(app) {
        log_failure("set the dock's clicks", window.set_ignore_cursor_events(!interactive));
    }
    log_failure("tell the dock it is hovered", app.emit_to(DOCK_WINDOW_LABEL, events::HOVER, interactive));
}

pub fn snapshot(app: &AppHandle) -> DockSnapshot {
    let controller = app.state::<DockController>();
    let state = controller.state();
    DockSnapshot { apps: state.apps.clone(), mode: settings(app).mode, revealed: state.revealed }
}

/// The page measured the bar's width (logical pixels).
pub fn set_width(app: &AppHandle, width: f64) {
    if !width.is_finite() || width <= 0.0 {
        return log::warn!("Ignoring an invalid dock width: {width}");
    }
    {
        let controller = app.state::<DockController>();
        let mut state = controller.state();
        if state.bar_width.is_some_and(|current| (current - width).abs() < 0.5) {
            return;
        }
        state.bar_width = Some(width);
    }
    place(app);
}

/// A click on an app: brings it forward, or minimises it when it is the one
/// in front (like a taskbar button); a pinned app without windows launches.
pub fn activate(app: &AppHandle, id: &str) {
    let (target, minimize) = {
        let controller = app.state::<DockController>();
        let state = controller.state();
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
        platform::minimize_window(target);
    } else {
        platform::activate_window(target);
    }
    refresh_apps(app);
}

/// The Start button: L8's Start panel, or Windows' Start menu (a setting).
/// Reads files for the panel: call it off the main thread.
pub fn open_start(app: &AppHandle, anchor_x: f64) {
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
    if let Some((x, bottom)) = anchor(app, anchor_x) {
        let looks = popover::LauncherLooks {
            show_phone: dock.start_show_phone,
            backdrop: dock.start_backdrop,
            frosted: matches!(dock.appearance.material, Material::Mica | Material::Acrylic),
        };
        popover::show_launcher(app, x, bottom, looks);
    }
}

/// Right-click on the Start button: the Win+X links, right above it.
pub fn show_start_menu(app: &AppHandle, anchor_x: f64) {
    if let Some((x, bottom)) = anchor(app, anchor_x) {
        popover::show_start_menu(app, x, bottom);
    }
}

pub fn run_start_action(app: &AppHandle, action: StartAction) {
    popover::run_start_action(app, action);
}

/// The desktops button: the list of virtual desktops above it.
pub fn show_desktops(app: &AppHandle, anchor_x: f64) {
    if let Some((x, bottom)) = anchor(app, anchor_x) {
        popover::show_desktops(app, x, bottom);
    }
}

/// Windows animates each step from one desktop to the next.
const DESKTOP_STEP_DELAY: Duration = Duration::from_millis(140);

/// Goes to a desktop by its position, one of Windows' own steps at a time.
pub fn switch_desktop(app: &AppHandle, index: usize) {
    popover::close(app, false);
    let current = platform::virtual_desktops().current;
    let shortcut = if index > current { SystemShortcut::NextDesktop } else { SystemShortcut::PreviousDesktop };
    thread::spawn(move || {
        for _ in 0..index.abs_diff(current) {
            if let Err(error) = platform::send_system_shortcut(shortcut) {
                return log::warn!("{error}");
            }
            thread::sleep(DESKTOP_STEP_DELAY);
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

/// Where an icon of the dock is on screen: the horizontal centre of the
/// icon (`anchor_x`, CSS pixels from the dock window's left) and the top of
/// the bar, both in physical pixels, for the popover to sit above it.
fn anchor(app: &AppHandle, anchor_x: f64) -> Option<(i32, i32)> {
    let window = dock_window(app)?;
    let scale = window.scale_factor().ok()?;
    let geometry = app.state::<DockController>().state().geometry?;
    Some((geometry.window.0 + (anchor_x * scale).round() as i32, geometry.bar.1))
}

fn find_app(app: &AppHandle, id: &str) -> Option<DockApp> {
    app.state::<DockController>().state().apps.iter().find(|entry| entry.id == id).cloned()
}

/// Opens the right-click menu of an app (`id`, with its jump list), or of
/// the dock itself (None). Reads files: call it off the main thread.
pub fn show_context_menu(app: &AppHandle, id: Option<&str>, anchor_x: f64) {
    let Some((x, bottom)) = anchor(app, anchor_x) else {
        return;
    };
    let entry = id.and_then(|id| find_app(app, id));
    popover::show_menu(app, entry, x, bottom);
}

/// The pointer rests on a running app: its window previews.
pub fn show_previews(app: &AppHandle, id: &str, anchor_x: f64) {
    let Some((x, bottom)) = anchor(app, anchor_x) else {
        return;
    };
    let Some(entry) = find_app(app, id) else {
        return;
    };
    let (active_window, geometry) = {
        let controller = app.state::<DockController>();
        let state = controller.state();
        (state.active_window, state.geometry)
    };
    let scale = dock_window(app).and_then(|window| window.scale_factor().ok()).unwrap_or(1.0);
    let flat_top = geometry.map(|geometry| geometry.flat_top(scale));
    popover::show_previews(app, entry, active_window, x, bottom, flat_top);
}

/// The pointer is on a part of the dock without previews (an app with no
/// window, a button, a gap), or the volume bar takes the room.
pub fn hide_previews(app: &AppHandle) {
    popover::hide_previews(app);
}

pub fn popover_ready(app: &AppHandle) {
    popover::page_ready(app);
}

pub fn popover_layout(app: &AppHandle, generation: u64, width: f64, height: f64, slots: Vec<PreviewSlot>) {
    popover::layout(app, generation, width, height, slots);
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
        platform::activate_window(handle);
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
                pinned.push(PinnedApp { path: path.clone(), name: entry.name.clone() });
            }
        }),
        MenuAction::Unpin => update_pins(app, |pinned| pinned.retain(|pin| apps::executable_id(&pin.path) != entry.id)),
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

/// Pinning goes through the settings like any other change (saved, and
/// Settings shows it at once).
fn update_pins(app: &AppHandle, change: impl FnOnce(&mut Vec<PinnedApp>)) {
    let mut next = app.state::<SettingsStore>().get();
    change(&mut next.dock.pinned);
    if let Err(error) = settings_sync::apply(app, next) {
        log::warn!("Cannot save the dock's apps: {error}");
    }
}

/// The dock settings changed: turning it on or off, or switching its mode,
/// takes or gives the taskbar back; anything else just redraws the dock.
pub fn settings_changed(app: &AppHandle, previous: &DockSettings) {
    let current = settings(app);
    if current.enabled != previous.enabled || current.mode != previous.mode {
        sync(app);
    } else if current.pinned != previous.pinned {
        refresh_apps(app);
    }
}

/// Reads the open windows and tells the page when the dock's apps changed.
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
    let changed = {
        let controller = app.state::<DockController>();
        let mut state = controller.state();
        // Our own windows (the dock, the notch, Settings) keep the app that
        // was in front; anything else outside the dock (the desktop, the
        // Start menu) means no app is.
        if platform::window_process(foreground) != own_process || own_shown.contains(&foreground) {
            state.active_window = if windows.iter().any(|window| window.handle == foreground) { foreground } else { 0 };
        }
        let mut running = apps::group_windows(&windows, state.active_window, &state.order);
        name_own_entry(app, &mut running);
        state.order = running.iter().map(|entry| entry.id.clone()).collect();
        let apps = apps::dock_entries(&pinned, running);
        let changed = apps != state.apps;
        state.apps = apps;
        changed.then(|| state.apps.clone())
    };
    if let Some(apps) = changed {
        let active_window = app.state::<DockController>().state().active_window;
        popover::sync_previews(app, &apps, active_window);
        log_failure("update the dock's apps", app.emit_to(DOCK_WINDOW_LABEL, events::APPS, apps));
    }
}

/// L8 Toolkit's own entry (its Settings window) shows the product's name,
/// not its executable's ("l8-tools-kits").
fn name_own_entry(app: &AppHandle, running: &mut [DockApp]) {
    let Some(own_id) = std::env::current_exe().ok().map(|path| apps::executable_id(&path.to_string_lossy())) else {
        return;
    };
    let product = app.config().product_name.clone().unwrap_or_else(|| app.package_info().name.clone());
    running.iter_mut().filter(|entry| entry.id == own_id).for_each(|entry| entry.name = product.clone());
}

/// Fullscreen apps (games, videos) get the whole screen, as with the taskbar.
fn sync_fullscreen(app: &AppHandle) {
    let covered = notch::is_covered_by_fullscreen_app(app);
    let changed = {
        let controller = app.state::<DockController>();
        let mut state = controller.state();
        let changed = state.stepped_aside != covered;
        state.stepped_aside = covered;
        changed
    };
    if !changed {
        return;
    }
    log::debug!("Dock {} a fullscreen app", if covered { "steps aside for" } else { "comes back after" });
    let Some(window) = dock_window(app) else {
        return;
    };
    if covered {
        set_interactive(app, false);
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

/// One pass of the pointer logic: auto-hide reveal and hide, and whether the
/// window takes the pointer.
fn follow_pointer(app: &AppHandle, at_edge: &mut Dwell, away: &mut Dwell, previews_away: &mut Dwell) {
    let (geometry, revealed, interactive, stepped_aside) = {
        let controller = app.state::<DockController>();
        let state = controller.state();
        (state.geometry, state.revealed, state.interactive, state.stepped_aside)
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
    // An open popover keeps the dock in; previews follow the pointer.
    let popover = popover::current(app);
    let over_popover = popover
        .as_ref()
        .and_then(|(_, _, rect)| *rect)
        .is_some_and(|(left, top, right, bottom)| x >= left && x < right && y >= top && y < bottom);
    if let Some((_, false, _)) = popover {
        if previews_away.update(!over && !over_popover && !button_down) >= PREVIEWS_LEAVE_TICKS {
            previews_away.0 = 0;
            popover::close(app, false);
        }
    }
    // The previews stand on the dock, under it in the z-order (its grown
    // icons stay in front): above the bar, over the previews, the pointer
    // goes to them, not to the dock's room for grown icons.
    let menu_open = popover.as_ref().is_some_and(|(_, menu, _)| *menu);
    let previews_open = popover.as_ref().is_some_and(|(_, menu, _)| !*menu);
    let in_previews = previews_open && over_popover && y < geometry.bar.1;
    let takes_pointer = (over && !in_previews) || menu_open;
    let over = over || (popover.is_some() && over_popover) || menu_open;
    let hide_delay_ticks = (dock.animation.hide_delay_ms / TICK.as_millis() as u32).max(1);

    if dock.mode == DockMode::AutoHide {
        if revealed {
            // It stays while the pointer is on it or still against the bottom
            // edge (sliding toward it), and while a button is held (a drag).
            let near = over || geometry.is_at_bottom_edge(x, y);
            if away.update(!near && !button_down) >= hide_delay_ticks {
                away.0 = 0;
                set_revealed(app, false);
                return;
            }
        } else {
            let arrived = geometry.is_at_bottom_edge(x, y) && !button_down;
            if at_edge.update(arrived) >= REVEAL_DWELL_TICKS {
                at_edge.0 = 0;
                set_revealed(app, true);
            }
            return;
        }
    }
    // Keep the pointer while a button is held on the dock (a press, a drag).
    if takes_pointer != interactive && !(interactive && button_down) {
        set_interactive(app, takes_pointer && revealed);
    }
}

/// Polls the pointer, Explorer's taskbar and the open windows. Cheap: a few
/// system calls per tick, and nothing at all while the dock is off.
fn start_watcher(app: AppHandle) {
    let spawned = thread::Builder::new().name("dock-watch".into()).spawn(move || {
        let mut tick = 0u32;
        let mut at_edge = Dwell::default();
        let mut away = Dwell::default();
        let mut previews_away = Dwell::default();
        loop {
            thread::sleep(TICK);
            tick = tick.wrapping_add(1);
            if !is_active(&app) || dock_window(&app).is_none() {
                continue;
            }
            if tick.is_multiple_of(TASKBAR_CHECK_EVERY_TICKS) {
                let restarted = {
                    let controller = app.state::<DockController>();
                    let state = controller.state();
                    state.reserved_with.is_some_and(|handle| handle != platform::primary_taskbar_handle())
                };
                if app.state::<Takeover>().enforce() {
                    log::debug!("Explorer rebuilt its taskbar: erased again");
                }
                if restarted {
                    log::info!("Explorer restarted: reserving the dock's strip again");
                    place(&app);
                }
                sync_fullscreen(&app);
                keep_shown(&app);
            }
            if tick.is_multiple_of(APPS_REFRESH_EVERY_TICKS) {
                refresh_apps(&app);
            }
            follow_pointer(&app, &mut at_edge, &mut away, &mut previews_away);
        }
    });
    if let Err(error) = spawned {
        log::error!("Cannot start the dock watcher: {error}");
    }
}
