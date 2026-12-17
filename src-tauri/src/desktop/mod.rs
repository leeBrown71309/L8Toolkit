//! Widgets on the desktop: clock, calendar, weather, monitoring, music and
//! groups of apps.
//!
//! One transparent window per screen covers it entirely; the page draws the
//! cards in it. Rust owns the windows' level, which is what the two display
//! modes are about:
//! * Fixed: the window rests right above the wallpaper, under every app. The
//!   shortcut hides the widgets and shows them again, without ever passing in
//!   front of a window.
//! * On demand: nothing at rest. The shortcut raises the window above every
//!   app and the widgets come in; they leave the way they came, then the
//!   window goes away.
//!
//! Arranging the widgets (edit mode) always happens in front, in both modes:
//! it takes the whole screen and the keyboard.
//!
//! At the desktop's level the window takes the pointer only over the cards, so
//! Explorer keeps the rest of the desktop (its menu, its icons).

mod icons;
mod items;
mod layout;
mod stage;
mod vitals;

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{
    AppHandle, Emitter, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

pub use items::DesktopItem;
pub use layout::DesktopWidget;
use stage::DesktopStage;
pub use vitals::Vitals;

use crate::dock;
use crate::notch;
use crate::platform::{self, ScreenRect, ShellVerb};
use crate::settings::{DesktopDisplayMode, DesktopSettings, SettingsStore};
use crate::status_area::{self, DrawnRect};

pub const PRIMARY_LABEL: &str = "desktop";
/// Keep in sync with `window-kind.ts` and `capabilities/default.json`.
const SECONDARY_LABEL_PREFIX: &str = "desktop-screen-";
/// The layout of the primary screen, whichever monitor that is.
const PRIMARY_LAYOUT: &str = "primary";

const LAYOUTS_FILE_NAME: &str = "desktop-widgets.json";
const ICONS_MARKER_FILE_NAME: &str = "desktop-icons-hidden.json";

pub mod events {
    /// Where the widgets should be now (`DesktopStage`).
    pub const STAGE: &str = "desktop:stage";
    /// A press outside the cards: the open menu or group folds.
    pub const DISMISS: &str = "desktop:dismiss";
    /// The pointer left the cards: names shown on hover go away.
    pub const POINTER_LEFT: &str = "desktop:pointer-left";
    /// The notch swells while widgets come out of it or go back in (bool).
    pub const NOTCH_SWELL: &str = "notch:swell";
}

const TICK: Duration = Duration::from_millis(50);
/// The window's level is checked every 100 ms (a few cheap queries).
const LEVEL_EVERY_TICKS: u32 = 2;
/// The list of screens is read every 500 ms, to follow one plugged in or out.
const SCREENS_EVERY_TICKS: u32 = 10;
/// A page that never says its widgets are gone does not keep the window up.
const SETTLE_TIMEOUT: Duration = Duration::from_millis(2500);

/// What a page needs to draw its screen.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopSnapshot {
    /// None: this screen never had widgets.
    pub widgets: Option<Vec<DesktopWidget>>,
    pub stage: DesktopStage,
    /// Height taken at the bottom by the dock or the taskbar (CSS px).
    pub bottom_inset: f64,
    pub primary: bool,
}

/// One screen's window.
#[derive(Default)]
struct ScreenState {
    layout: String,
    screen: Option<ScreenRect>,
    scale: f64,
    bottom_inset: f64,
    page_ready: bool,
    /// Its layout holds a locked widget, which may stay while the others are away.
    has_locked: bool,
    /// Above the other windows right now (it stays so while its widgets leave).
    raised: bool,
    /// It had the keyboard since it was raised: losing it sends it back.
    focused: bool,
    /// The window takes the pointer.
    interactive: bool,
    /// Where the cards are, in CSS px.
    rects: Vec<DrawnRect>,
    /// A menu or a group is open: a press elsewhere folds it.
    dismissable: bool,
    /// Waiting for the page to finish its exit, since then.
    leaving_since: Option<Instant>,
}

#[derive(Default)]
struct State {
    stage: DesktopStage,
    screens: BTreeMap<String, ScreenState>,
    /// What had the keyboard before the widgets came in front.
    previous_window: isize,
}

pub struct DesktopController {
    state: Mutex<State>,
    layouts: layout::LayoutStore,
    icons: icons::IconsCover,
    vitals: vitals::VitalsMeter,
}

impl DesktopController {
    fn state(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

fn settings(app: &AppHandle) -> DesktopSettings {
    app.state::<SettingsStore>().read(|settings| settings.desktop.clone())
}

pub fn is_desktop_label(label: &str) -> bool {
    label == PRIMARY_LABEL || secondary_index(label).is_some()
}

fn secondary_index(label: &str) -> Option<usize> {
    let number: usize = label.strip_prefix(SECONDARY_LABEL_PREFIX)?.parse().ok()?;
    number.checked_sub(1)
}

fn window(app: &AppHandle, label: &str) -> Option<WebviewWindow> {
    app.get_webview_window(label)
}

fn window_handle(window: &WebviewWindow) -> isize {
    #[cfg(windows)]
    if let Ok(hwnd) = window.hwnd() {
        return hwnd.0 as isize;
    }
    0
}

fn log_failure<T, E: std::fmt::Display>(action: &str, outcome: Result<T, E>) {
    if let Err(error) = outcome {
        log::warn!("Cannot {action}: {error}");
    }
}

fn labels(app: &AppHandle) -> Vec<String> {
    app.state::<DesktopController>().state().screens.keys().cloned().collect()
}

/// Called once at startup.
pub fn initialize(app: &AppHandle, data_dir: PathBuf) {
    app.manage(DesktopController {
        state: Mutex::default(),
        layouts: layout::LayoutStore::load(data_dir.join(LAYOUTS_FILE_NAME)),
        icons: icons::IconsCover::new(data_dir.join(ICONS_MARKER_FILE_NAME)),
        vitals: vitals::VitalsMeter::default(),
    });
    start_watcher(app.clone());
    sync(app);
}

/// Creates or removes the windows, and puts the widgets in their resting place.
fn sync(app: &AppHandle) {
    let desktop = settings(app);
    let controller = app.state::<DesktopController>();
    controller.icons.apply(desktop.enabled && desktop.hide_icons);
    if !desktop.enabled {
        for label in labels(app) {
            remove_window(app, &label);
        }
        controller.state().stage = DesktopStage::default();
        return;
    }
    controller.state().stage = DesktopStage::resting(desktop.display_mode);
    reconcile(app);
    apply_stage(app);
}

pub fn settings_changed(app: &AppHandle, previous: &DesktopSettings) {
    let now = settings(app);
    let placed_again = now.enabled != previous.enabled
        || now.display_mode != previous.display_mode
        || now.all_screens != previous.all_screens
        || now.hide_icons != previous.hide_icons;
    if placed_again {
        sync(app);
    }
}

/// Gives the desktop icons back before the app exits.
pub fn shutdown(app: &AppHandle) {
    if let Some(controller) = app.try_state::<DesktopController>() {
        controller.icons.apply(false);
    }
}

/// The screens the widgets live on: window label and monitor.
fn wanted_screens(app: &AppHandle) -> Vec<(String, Monitor)> {
    let primary = app.primary_monitor().ok().flatten().map(|monitor| (PRIMARY_LABEL.to_string(), monitor));
    let mut screens: Vec<(String, Monitor)> = primary.into_iter().collect();
    if settings(app).all_screens {
        let others = dock::secondary_monitors(app).into_iter().enumerate();
        screens.extend(others.map(|(index, monitor)| (format!("{SECONDARY_LABEL_PREFIX}{}", index + 1), monitor)));
    }
    screens
}

/// A monitor keeps its layout wherever it is plugged: named by its device,
/// not by its position.
fn layout_key(label: &str, monitor: &Monitor) -> String {
    if label == PRIMARY_LABEL {
        return PRIMARY_LAYOUT.to_string();
    }
    let displays = platform::list_displays().unwrap_or_else(|error| {
        log::warn!("{error}");
        Vec::new()
    });
    monitor
        .name()
        .and_then(|name| displays.into_iter().find(|display| display.gdi_name == *name))
        .map_or_else(|| label.to_string(), |display| display.id)
}

fn reconcile(app: &AppHandle) {
    let wanted = wanted_screens(app);
    for label in labels(app).into_iter().filter(|label| !wanted.iter().any(|(kept, _)| kept == label)) {
        remove_window(app, &label);
    }
    for (label, monitor) in wanted {
        let layout = layout_key(&label, &monitor);
        let scale = monitor.scale_factor();
        let screen = dock::monitor_rect(&monitor);
        let work_area = monitor.work_area();
        let work_bottom = work_area.position.y + work_area.size.height as i32;
        let bottom_inset = f64::from((screen.3 - work_bottom).max(0)) / scale;
        let (is_new, redraw) = {
            let controller = app.state::<DesktopController>();
            let mut state = controller.state();
            let is_new = !state.screens.contains_key(&label);
            let entry = state.screens.entry(label.clone()).or_default();
            // Another monitor, or a dock that came or went: the page reads its screen again.
            let redraw = !is_new && (entry.layout != layout || entry.bottom_inset != bottom_inset);
            entry.has_locked = controller.layouts.has_locked(&layout);
            entry.layout = layout;
            entry.screen = Some(screen);
            entry.scale = scale;
            entry.bottom_inset = bottom_inset;
            (is_new, redraw)
        };
        if is_new {
            create_window(app, label);
            continue;
        }
        place(app, &label);
        if redraw {
            if let Some(window) = window(app, &label) {
                log_failure("reload the widgets", window.reload());
            }
        }
    }
}

fn create_window(app: &AppHandle, label: String) {
    // Window creation must not block the event loop: do it from a worker.
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let created = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
            .title("L8 Desktop")
            .additional_browser_args(crate::webview_memory::BROWSER_ARGUMENTS)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .skip_taskbar(true)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .focused(false)
            // A click on a widget leaves the focus, and the windows' order, alone.
            .focusable(false)
            .visible(false)
            .build();
        match created {
            Ok(window) => {
                platform::remove_window_frame(window_handle(&window));
                log_failure("make the widgets' window click-through", window.set_ignore_cursor_events(true));
                crate::appearance::apply(&app);
                place(&app, &label);
            }
            Err(error) => {
                log::error!("Cannot create the {label} window: {error}");
                app.state::<DesktopController>().state().screens.remove(&label);
            }
        }
    });
}

fn remove_window(app: &AppHandle, label: &str) {
    app.state::<DesktopController>().state().screens.remove(label);
    if let Some(window) = window(app, label) {
        // `destroy`, not `close`: closing it is refused on purpose.
        log_failure("remove the widgets' window", window.destroy());
    }
}

/// Covers the screen, one pixel short: Windows takes a focused window of
/// exactly the screen's size for a game, and silences notifications.
fn place(app: &AppHandle, label: &str) {
    let Some(screen) = app.state::<DesktopController>().state().screens.get(label).and_then(|state| state.screen) else {
        return;
    };
    let Some(window) = window(app, label) else {
        return;
    };
    let (left, top, right, bottom) = screen;
    // Position first so the size is applied with the target monitor's DPI.
    log_failure("place the widgets", window.set_position(PhysicalPosition::new(left, top)));
    let size = PhysicalSize::new((right - left) as u32, (bottom - top - 1) as u32);
    log_failure("size the widgets", window.set_size(size));
}

/// The page drew itself: its window can be shown.
pub fn page_ready(app: &AppHandle, label: &str) {
    if let Some(state) = app.state::<DesktopController>().state().screens.get_mut(label) {
        state.page_ready = true;
    }
    apply_stage(app);
}

pub fn snapshot(app: &AppHandle, label: &str) -> DesktopSnapshot {
    let controller = app.state::<DesktopController>();
    let (stage, layout, bottom_inset) = {
        let state = controller.state();
        let screen = state.screens.get(label);
        (state.stage, screen.map(|screen| screen.layout.clone()), screen.map_or(0.0, |screen| screen.bottom_inset))
    };
    let widgets = layout.and_then(|layout| controller.layouts.get(&layout));
    DesktopSnapshot { widgets, stage, bottom_inset, primary: label == PRIMARY_LABEL }
}

pub fn save_layout(app: &AppHandle, label: &str, widgets: Vec<DesktopWidget>) -> Result<(), String> {
    let controller = app.state::<DesktopController>();
    let layout = controller.state().screens.get(label).map(|screen| screen.layout.clone());
    let Some(layout) = layout else {
        return Err(format!("{label} has no screen"));
    };
    controller.layouts.set(&layout, widgets)?;
    let has_locked = controller.layouts.has_locked(&layout);
    let changed = controller
        .state()
        .screens
        .get_mut(label)
        .is_some_and(|screen| std::mem::replace(&mut screen.has_locked, has_locked) != has_locked);
    if changed {
        keep_at_rest(app, label);
    }
    Ok(())
}

/// The first widget of an empty desktop was locked, or the last one unlocked:
/// the window comes onto the desktop or goes away. Only while the others are away.
fn keep_at_rest(app: &AppHandle, label: &str) {
    let on_desktop = {
        let controller = app.state::<DesktopController>();
        let state = controller.state();
        let Some(screen) = state.screens.get(label).filter(|screen| !state.stage.shown && !screen.raised) else {
            return;
        };
        state.stage.is_on_desktop(screen.has_locked)
    };
    if on_desktop {
        rest(app, label);
    } else if let Some(window) = window(app, label) {
        log_failure("hide the widgets", window.hide());
        crate::webview_memory::rest_when_idle(&window);
    }
}

/// What the page draws now: the pointer goes through everywhere else.
pub fn set_hit_area(app: &AppHandle, label: &str, rects: Vec<DrawnRect>, dismissable: bool) {
    if let Some(screen) = app.state::<DesktopController>().state().screens.get_mut(label) {
        screen.rects = rects;
        screen.dismissable = dismissable;
    }
}

fn set_stage(app: &AppHandle, next: impl FnOnce(DesktopStage, DesktopDisplayMode) -> DesktopStage) {
    let desktop = settings(app);
    if !desktop.enabled {
        return log::debug!("The desktop widgets are off");
    }
    let foreground = platform::foreground_window();
    {
        let controller = app.state::<DesktopController>();
        let mut state = controller.state();
        let stage = next(state.stage, desktop.display_mode);
        if stage == state.stage {
            return;
        }
        if stage.front && !state.stage.front {
            state.previous_window = foreground;
        }
        log::debug!("Desktop widgets: {stage:?}");
        state.stage = stage;
    }
    apply_stage(app);
}

/// The shortcut.
pub fn toggle(app: &AppHandle) {
    set_stage(app, DesktopStage::toggled);
}

/// Esc, a press beside the widgets, another app coming forward.
pub fn send_back(app: &AppHandle) {
    set_stage(app, |stage, mode| if stage.front { DesktopStage::resting(mode) } else { stage });
}

/// Starts or ends the edit mode.
pub fn set_editing(app: &AppHandle, editing: bool) {
    set_stage(app, |stage, mode| match (editing, stage.editing) {
        (true, _) => DesktopStage::arranging(),
        (false, true) => DesktopStage::arranged(mode),
        (false, false) => stage,
    });
}

/// Brings each window to where the stage wants it. A window whose widgets
/// must leave stays up until its page says they are gone (`settled`).
fn apply_stage(app: &AppHandle) {
    let (stage, screens) = {
        let controller = app.state::<DesktopController>();
        let mut state = controller.state();
        let stage = state.stage;
        let mut screens = Vec::new();
        for (label, screen) in state.screens.iter_mut().filter(|(_, screen)| screen.page_ready) {
            let waits = !stage.shown || (screen.raised && !stage.front);
            screen.leaving_since = waits.then(Instant::now);
            screens.push((label.clone(), waits));
        }
        (stage, screens)
    };
    for (label, waits) in screens {
        if !waits && stage.front {
            raise(app, &label);
        } else if !waits {
            rest(app, &label);
        }
        log_failure("tell the widgets where to be", app.emit_to(label.as_str(), events::STAGE, stage));
    }
}

/// The page's widgets finished leaving: its window goes back down, or away.
pub fn settled(app: &AppHandle, label: &str) {
    let on_desktop = {
        let controller = app.state::<DesktopController>();
        let mut state = controller.state();
        let stage = state.stage;
        let Some(screen) = state.screens.get_mut(label) else {
            return;
        };
        // The shortcut was pressed again meanwhile: they are coming back.
        if screen.leaving_since.take().is_none() {
            return;
        }
        stage.is_on_desktop(screen.has_locked)
    };
    lower(app, label);
    if on_desktop {
        // The locked ones stayed: on the desktop, even if they were never in front.
        rest(app, label);
    } else if let Some(window) = window(app, label) {
        log_failure("hide the widgets", window.hide());
        crate::webview_memory::rest_when_idle(&window);
    }
}

/// In front of every app, with the keyboard.
fn raise(app: &AppHandle, label: &str) {
    let Some(window) = window(app, label) else {
        return;
    };
    let already = {
        let controller = app.state::<DesktopController>();
        let mut state = controller.state();
        let Some(screen) = state.screens.get_mut(label) else {
            return;
        };
        screen.interactive = true;
        std::mem::replace(&mut screen.raised, true)
    };
    if already {
        return;
    }
    log_failure("let the widgets take the keyboard", window.set_focusable(true));
    log_failure("raise the widgets", window.set_always_on_top(true));
    log_failure("set the widgets' clicks", window.set_ignore_cursor_events(false));
    crate::webview_memory::wake(&window);
    log_failure("show the widgets", window.show());
    // The notch, the dock and the status area stay reachable above the veil.
    let above = shell_handles(app);
    let takes_keyboard = label == PRIMARY_LABEL;
    let handle = window_handle(&window);
    let focused = app.run_on_main_thread(move || {
        if takes_keyboard {
            platform::force_foreground(handle);
        }
        above.into_iter().for_each(platform::raise_window);
    });
    log_failure("bring the widgets forward", focused);
    if takes_keyboard {
        log_failure("focus the widgets' page", window.set_focus());
    }
}

/// The notch, the status area and the docks.
fn shell_handles(app: &AppHandle) -> Vec<isize> {
    let mut handles = dock::dock_handles(app);
    let others = [status_area::WINDOW_LABEL, notch::NOTCH_WINDOW_LABEL];
    handles.extend(others.into_iter().filter_map(|label| window(app, label)).map(|window| window_handle(&window)));
    handles
}

/// Back under the apps, giving the keyboard back to the one that had it.
fn lower(app: &AppHandle, label: &str) {
    let Some(window) = window(app, label) else {
        return;
    };
    let (was_raised, previous) = {
        let controller = app.state::<DesktopController>();
        let mut state = controller.state();
        let previous = state.previous_window;
        let Some(screen) = state.screens.get_mut(label) else {
            return;
        };
        screen.focused = false;
        screen.interactive = false;
        (std::mem::replace(&mut screen.raised, false), previous)
    };
    if !was_raised {
        return;
    }
    let handle = window_handle(&window);
    let had_keyboard = platform::foreground_window() == handle;
    log_failure("set the widgets' clicks", window.set_ignore_cursor_events(true));
    log_failure("lower the widgets", window.set_always_on_top(false));
    log_failure("release the keyboard", window.set_focusable(false));
    platform::settle_on_desktop(handle);
    if had_keyboard {
        platform::restore_foreground(previous);
    }
}

/// On the desktop, under every app.
fn rest(app: &AppHandle, label: &str) {
    let Some(window) = window(app, label) else {
        return;
    };
    if !window.is_visible().unwrap_or(false) {
        crate::webview_memory::wake(&window);
        log_failure("show the widgets", window.show());
    }
    platform::settle_on_desktop(window_handle(&window));
}

/// The Desktop's content, for "Tidy my desktop". Blocking.
pub fn desktop_items(app: &AppHandle) -> Vec<DesktopItem> {
    items::desktop_items(app)
}

/// Opens something a group holds, and nothing else.
pub fn open_item(app: &AppHandle, target: &str) -> Result<(), String> {
    if !app.state::<DesktopController>().layouts.holds_target(target) {
        return Err(format!("{target} is not in a group of the desktop"));
    }
    platform::shell_open(target, ShellVerb::Open)?;
    // Started from the front: the app's window must not open under the widgets.
    send_back(app);
    Ok(())
}

/// How busy the PC is. Blocking.
pub fn vitals(app: &AppHandle) -> Vitals {
    app.state::<DesktopController>().vitals.read()
}

/// The page asks the notch to swell while it gives or takes the widgets.
pub fn swell_notch(app: &AppHandle, swollen: bool) {
    log_failure("swell the notch", app.emit_to(notch::NOTCH_WINDOW_LABEL, events::NOTCH_SWELL, swollen));
}

fn screens_signature(app: &AppHandle) -> Vec<(ScreenRect, i32)> {
    let monitors = app.available_monitors().unwrap_or_default();
    // The work area counts: it moves with the dock or the taskbar.
    monitors.iter().map(|monitor| (dock::monitor_rect(monitor), monitor.work_area().size.height as i32)).collect()
}

/// A point of the screen on one of the cards (rects in CSS px of the window).
fn is_over(screen: ScreenRect, scale: f64, rects: &[DrawnRect], (x, y): (i32, i32)) -> bool {
    let local_x = f64::from(x - screen.0) / scale;
    let local_y = f64::from(y - screen.1) / scale;
    rects
        .iter()
        .any(|rect| local_x >= rect.left && local_x < rect.right && local_y >= rect.top && local_y < rect.bottom)
}

/// At the desktop's level: the window takes the pointer over the cards only,
/// and a press elsewhere folds what is open.
fn follow_pointer(app: &AppHandle, label: &str, pressed: bool, button_down: bool) {
    let Some(pointer) = platform::cursor_position() else {
        return;
    };
    let (over, interactive, dismissed) = {
        let controller = app.state::<DesktopController>();
        let mut state = controller.state();
        let stage = state.stage;
        let Some(screen) = state.screens.get_mut(label) else {
            return;
        };
        let Some(area) = screen
            .screen
            .filter(|_| !screen.raised && stage.is_on_desktop(screen.has_locked))
        else {
            return;
        };
        let over = is_over(area, screen.scale, &screen.rects, pointer);
        let dismissed = pressed && !over && screen.dismissable;
        if dismissed {
            screen.dismissable = false;
        }
        (over, screen.interactive, dismissed)
    };
    if dismissed {
        log_failure("fold the widgets' menu", app.emit_to(label, events::DISMISS, ()));
    }
    // A held button is a drag: started on a card it keeps the pointer, started
    // elsewhere (a file over the desktop) it must not be caught.
    if over == interactive || button_down {
        return;
    }
    if let Some(screen) = app.state::<DesktopController>().state().screens.get_mut(label) {
        screen.interactive = over;
    }
    if let Some(window) = window(app, label) {
        log_failure("set the widgets' clicks", window.set_ignore_cursor_events(!over));
    }
    if !over {
        log_failure("tell the widgets the pointer left", app.emit_to(label, events::POINTER_LEFT, ()));
    }
}

/// In front, another window taking the keyboard (Alt+Tab, the dock, an app
/// that opens) means the user moved on: the widgets go back.
fn follow_focus(app: &AppHandle) {
    let foreground = platform::foreground_window();
    let own: Vec<isize> =
        labels(app).iter().filter_map(|label| window(app, label)).map(|window| window_handle(&window)).collect();
    let on_widgets = own.contains(&foreground);
    let moved_on = {
        let controller = app.state::<DesktopController>();
        let mut state = controller.state();
        if !state.stage.front {
            return;
        }
        let Some(screen) = state.screens.get_mut(PRIMARY_LABEL).filter(|screen| screen.raised) else {
            return;
        };
        screen.focused |= on_widgets;
        // No window at all has the keyboard for an instant while it changes hands.
        screen.focused && !on_widgets && foreground != 0
    };
    if moved_on {
        log::debug!("Another window took the keyboard: the widgets go back");
        send_back(app);
    }
}

/// Windows at rest stay right above the desktop, "Show desktop" included; one
/// whose page never finished its exit is put away.
fn keep_level(app: &AppHandle) {
    let mut resting = Vec::new();
    let mut late = Vec::new();
    {
        let controller = app.state::<DesktopController>();
        let state = controller.state();
        for (label, screen) in &state.screens {
            if screen.leaving_since.is_some_and(|since| since.elapsed() > SETTLE_TIMEOUT) {
                late.push(label.clone());
            } else if screen.page_ready
                && !screen.raised
                && state.stage.is_on_desktop(screen.has_locked)
            {
                resting.push(label.clone());
            }
        }
    }
    for label in late {
        log::debug!("The {label} page did not finish its exit in time");
        settled(app, &label);
    }
    for window in resting.iter().filter_map(|label| window(app, label)) {
        if platform::settle_on_desktop(window_handle(&window)) {
            log::debug!("The {} window went back to the desktop's level", window.label());
        }
    }
}

fn start_watcher(app: AppHandle) {
    let spawned = thread::Builder::new().name("desktop-watch".into()).spawn(move || {
        let mut tick = 0u32;
        let mut was_down = false;
        let mut known_screens = None;
        loop {
            thread::sleep(TICK);
            tick = tick.wrapping_add(1);
            if !settings(&app).enabled {
                known_screens = None;
                continue;
            }
            if tick.is_multiple_of(SCREENS_EVERY_TICKS) {
                let signature = screens_signature(&app);
                if known_screens.as_ref().is_some_and(|known| *known != signature) {
                    log::info!("The screens changed: placing the widgets again");
                    reconcile(&app);
                }
                known_screens = Some(signature);
            }
            if tick.is_multiple_of(LEVEL_EVERY_TICKS) {
                keep_level(&app);
                follow_focus(&app);
            }
            let button_down = platform::left_button_down();
            let pressed = button_down && !was_down;
            was_down = button_down;
            for label in labels(&app) {
                follow_pointer(&app, &label, pressed, button_down);
            }
        }
    });
    if let Err(error) = spawned {
        log::error!("Cannot start the desktop watcher: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_name_the_desktop_windows_only() {
        assert!(is_desktop_label("desktop"));
        assert!(is_desktop_label("desktop-screen-2"));
        assert!(!is_desktop_label("desktop-screen-0"));
        assert!(!is_desktop_label("dock-screen-1"));
    }

    #[test]
    fn the_pointer_is_on_a_card_whatever_the_scale_and_the_screen() {
        let card = DrawnRect { left: 100.0, top: 50.0, right: 200.0, bottom: 150.0 };
        let left_screen: ScreenRect = (-1920, 0, 0, 1080);
        assert!(is_over(left_screen, 1.25, &[card], (-1920 + 130, 70)));
        assert!(!is_over(left_screen, 1.25, &[card], (-1920 + 110, 70)), "left of it once scaled");
        assert!(!is_over(left_screen, 1.0, &[], (-1800, 70)));
    }
}
