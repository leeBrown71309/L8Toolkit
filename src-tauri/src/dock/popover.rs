//! The dock's popover: one small window above the dock, drawn by our page in
//! the dock's own look, for an app's right-click menu (with its jump list)
//! and for its window previews on hover.
//!
//! The page lays the content out and reports its size (and, for previews,
//! where each preview goes); Rust then places the window above the app's
//! icon, shows it, and asks DWM to draw the live previews into those spots.

use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

use super::apps::DockApp;
use super::jump_list::{self, JumpCategory};
use super::menu::{self, MenuEntry};
use super::start_menu::{self, StartAction};
use crate::platform::{self, ScreenRect};

pub const POPOVER_WINDOW_LABEL: &str = "dock-popover";

pub mod events {
    /// What the popover shows (PopoverContent), or None to clear it.
    pub const CONTENT: &str = "dock-popover:content";
    /// The window is on screen: the page plays its entrance.
    pub const SHOWN: &str = "dock-popover:shown";
    /// Where the previews' card stands in the window, as [generation, CSS px
    /// from the window's left]: the window spans the dock's top edge, so the
    /// card can grow, shrink and move inside it without the window changing.
    pub const SHIFT: &str = "dock-popover:shift";
    /// The Start panel is closing: the page plays its exit, then the window hides.
    pub const CLOSING: &str = "dock-popover:closing";
    /// The menu of an app of the open group, shown inside its small dock.
    pub const MEMBER_MENU: &str = "dock-popover:member-menu";
}

/// An app's own menu, shown inside its group's small dock (which stays).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemberMenu {
    pub app: PopoverApp,
    pub categories: Vec<JumpCategory>,
    pub entries: Vec<MenuEntry>,
}

/// How long the Start panel's exit plays before its window hides.
const LAUNCHER_EXIT: Duration = Duration::from_millis(170);
/// How long the previews take to sink back into the dock before hiding.
const PREVIEWS_EXIT: Duration = Duration::from_millis(170);
/// A stack's fan folds back down, the top file first (see popover.css), before its window hides.
const STACK_EXIT: Duration = Duration::from_millis(420);
/// What stands on the dock reaches this far (logical px) into it: the dock is
/// drawn above, and no hairline of the desktop shows between the two.
const STAND_OVERLAP: f64 = 2.0;
/// A group's small dock that gave way to the volume bar comes back within this long.
const RESUME_GROUP_WINDOW: Duration = Duration::from_secs(8);

/// The screen behind the Start panel, captured small just before it shows.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherBackdrop {
    /// The screen behind is dimmed (the effect is on), with or without `stage`.
    pub dim: bool,
    /// Lightly blurred, under the whole stage.
    pub stage: Option<String>,
    /// Heavily blurred and small, behind the glass in Mica and Acrylic.
    pub frost: Option<String>,
}

/// Space between the dock and the popover, logical pixels.
const GAP: f64 = 6.0;
/// The page's room around the card (WINDOW_PADDING in dock-popover.tsx).
const PREVIEW_WINDOW_PADDING: f64 = 16.0;
/// The popover stays this far from the screen's sides, logical pixels.
const SCREEN_MARGIN: f64 = 8.0;
/// Live previews appear once the card's entrance is mostly done.
/// They rise out of the dock first (popover.css): the live images land
/// once the small dock has nearly reached its place.
const THUMBNAIL_DELAY: Duration = Duration::from_millis(220);
/// A press on the Start button closes the open Start panel before its click
/// arrives (the dock puts the popover away on any press, the panel closes
/// when it loses the focus): a click this soon after is that same press.
const LAUNCHER_TOGGLE_WINDOW: Duration = Duration::from_millis(400);

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PopoverApp {
    pub id: String,
    pub name: String,
    pub executable: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewWindow {
    pub handle: isize,
    pub title: String,
    /// Width over height, so the page sizes the card to the window.
    pub aspect: f64,
    pub minimized: bool,
    pub active: bool,
    /// The app the window belongs to (its icon), for previews that mix several apps.
    pub executable: Option<String>,
}

/// One app of a group's small dock.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupMember {
    pub app: PopoverApp,
    pub windows: Vec<PreviewWindow>,
    pub active: bool,
}

/// What a context menu of the dock is about.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ItemTarget {
    /// A stack, by its folder.
    Stack { path: String },
    /// A group of apps, by its id.
    Group { id: String },
    /// A group of stacks, by its id.
    StackGroup { id: String },
}

/// How a right-click menu of an app (or of the dock, for None) is told apart,
/// for a second right-click to close it.
pub fn menu_key(app: Option<&str>) -> String {
    format!("menu:{}", app.unwrap_or("dock"))
}

/// The same for the menu of a stack or a group.
pub fn item_menu_key(target: &ItemTarget) -> String {
    match target {
        ItemTarget::Stack { path } => format!("item:stack:{path}"),
        ItemTarget::Group { id } => format!("item:group:{id}"),
        ItemTarget::StackGroup { id } => format!("item:stackgroup:{id}"),
    }
}

/// What a context menu of the dock offers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ItemAction {
    OpenFolder,
    RemoveStack,
    Ungroup,
    /// A line or some room right after a group in the dock.
    AddSeparator,
    AddSpace,
    RemoveGap,
}

/// A virtual desktop as the desktops menu lists it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopView {
    /// The user's name for it; None: the page shows "Desktop N".
    pub name: Option<String>,
    pub current: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum PopoverContent {
    Menu {
        app: Option<PopoverApp>,
        categories: Vec<JumpCategory>,
        entries: Vec<MenuEntry>,
    },
    /// `max_width`: CSS px of the dock's flat top edge, which the previews
    /// stand on; they shrink (then wrap) to stay within it.
    Previews {
        app: PopoverApp,
        windows: Vec<PreviewWindow>,
        max_width: Option<f64>,
    },
    /// The Start button's right-click menu (its entries live in the page).
    Start,
    Desktops {
        desktops: Vec<DesktopView>,
    },
    /// A group of apps: a small dock of them standing on the dock. Hovering
    /// one of them shows its previews above it (the page's doing).
    Group {
        id: String,
        members: Vec<GroupMember>,
        max_width: Option<f64>,
    },
    /// A group of stacks: a small dock of their folders standing on the dock;
    /// a folder's latest files open above it (the page asks for them).
    StackGroup {
        id: String,
        stacks: Vec<crate::settings::StackFolder>,
        max_width: Option<f64>,
    },
    /// The right-click menu of a stack or a group.
    ItemMenu {
        target: ItemTarget,
        title: String,
        entries: Vec<ItemAction>,
    },
    /// The name of the icon the pointer rests on, in place of a browser tooltip.
    Label {
        text: String,
    },
    /// A stack: the latest files of a folder, in a fan above its icon.
    Stack {
        name: String,
        /// The folder itself ("Open folder" is the fan's last entry).
        path: String,
        entries: Vec<super::stacks::StackEntry>,
    },
    /// L8's Start panel, over the whole screen, the dock raised above it.
    /// `dock_height`: CSS px the dock covers at the bottom.
    Launcher {
        overview: crate::start::StartOverview,
        show_phone: bool,
        dock_height: f64,
        backdrop: LauncherBackdrop,
    },
}

impl PopoverContent {
    /// Menus take the keyboard and close when the user goes elsewhere;
    /// previews follow the pointer instead.
    fn is_menu(&self) -> bool {
        !matches!(self, PopoverContent::Previews { .. } | PopoverContent::Label { .. })
    }

    /// A small dock standing on the dock's top edge: window previews or a
    /// group's apps. They share the window's placement, and the dock joins them.
    fn stands_on_dock(&self) -> bool {
        matches!(
            self,
            PopoverContent::Previews { .. } | PopoverContent::Group { .. } | PopoverContent::StackGroup { .. }
        )
    }

    /// What a second click on the icon it came from toggles: a stack's folder
    /// or a group's key.
    fn toggle_key(&self) -> Option<String> {
        match self {
            PopoverContent::Stack { path, .. } => Some(path.clone()),
            PopoverContent::Group { id, .. } => Some(format!("group:{id}")),
            PopoverContent::StackGroup { id, .. } => Some(format!("stackgroup:{id}")),
            PopoverContent::Menu { app, .. } => Some(menu_key(app.as_ref().map(|app| app.id.as_str()))),
            PopoverContent::ItemMenu { target, .. } => Some(item_menu_key(target)),
            _ => None,
        }
    }
}

/// Where the page wants a live preview, in CSS pixels of the popover window.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewSlot {
    pub handle: isize,
    pub left: f64,
    pub top: f64,
    pub width: f64,
    pub height: f64,
}

struct OpenPopover {
    content: PopoverContent,
    /// The app it was opened on (actions and jump list items apply to it).
    app: Option<DockApp>,
    /// Horizontal centre of the app's icon and top of the dock, physical px.
    anchor_x: i32,
    /// For previews: the flat part of the dock's top edge, physical px.
    flat_top: Option<(i32, i32)>,
    bottom: i32,
    rect: Option<ScreenRect>,
    thumbnails: Vec<isize>,
    /// The window that had the focus before the menu took it.
    previous_foreground: isize,
    /// Bumped at each opening: a late layout report for an older one is dropped.
    generation: u64,
    /// The jump list of the app whose menu is open inside a group's small dock.
    member_categories: Option<Vec<JumpCategory>>,
}

#[derive(Default)]
pub struct PopoverController {
    open: Mutex<Option<OpenPopover>>,
    generation: Mutex<u64>,
    launcher_closed_at: Mutex<Option<Instant>>,
    /// The stack (its folder) or group (`group:<id>`) whose popover closed
    /// last, and when: the press that closed it also clicks its icon, which
    /// must not open it again.
    item_closed: Mutex<Option<(String, Instant)>>,
    /// A group's small dock that gave way to the volume bar, to come back after it.
    resume_group: Mutex<Option<ResumeGroup>>,
    /// Tallest previews window since the previews opened, physical px (0: none).
    /// The window never gets shorter while previews follow the pointer: its
    /// bottom edge is the dock's top edge, and resizing it from one app to the
    /// next left a gap there for a frame.
    previews_height: Mutex<i32>,
}

impl PopoverController {
    fn open(&self) -> std::sync::MutexGuard<'_, Option<OpenPopover>> {
        self.open.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

fn popover_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(POPOVER_WINDOW_LABEL)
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

/// Created with the dock, hidden: its page is ready by the first right-click.
pub fn create_window(app: &AppHandle) {
    if popover_window(app).is_some() {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let created = WebviewWindowBuilder::new(&app, POPOVER_WINDOW_LABEL, WebviewUrl::App("index.html".into()))
            .title("L8 Dock menu")
            .additional_browser_args(crate::webview_memory::BROWSER_ARGUMENTS)
            // Large while hidden, so the page measures its content freely.
            .inner_size(900.0, 640.0)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .focused(false)
            .visible(false)
            .build();
        if let Err(error) = created {
            log::error!("Cannot create the dock popover: {error}");
        }
    });
}

fn app_of(entry: &DockApp) -> PopoverApp {
    PopoverApp { id: entry.id.clone(), name: entry.name.clone(), executable: entry.executable.clone() }
}

/// Opens a menu: an app's (with its jump list) or the dock's.
pub fn show_menu(app: &AppHandle, entry: Option<DockApp>, anchor_x: i32, bottom: i32) {
    let content = match &entry {
        Some(entry) => {
            let identity = jump_list::AppIdentity {
                window: entry.windows.first().map(|window| window.handle),
                executable: entry.executable.as_deref(),
            };
            PopoverContent::Menu {
                app: Some(app_of(entry)),
                categories: jump_list::load(&identity),
                entries: menu::app_entries(entry),
            }
        }
        None => PopoverContent::Menu { app: None, categories: Vec::new(), entries: menu::dock_entries() },
    };
    open(app, content, entry, anchor_x, bottom);
}

/// The menu of an app of the open group, inside its small dock: the small
/// dock stays, so it is clear which app the menu is about. The menu's
/// entries and jump list items then apply to that app. False when no group
/// is open (the caller opens the menu on its own instead). Reads the app's
/// jump list: call it off the main thread.
pub fn show_member_menu(app: &AppHandle, entry: DockApp) -> bool {
    let identity = jump_list::AppIdentity {
        window: entry.windows.first().map(|window| window.handle),
        executable: entry.executable.as_deref(),
    };
    let categories = jump_list::load(&identity);
    let menu = MemberMenu { app: app_of(&entry), categories: categories.clone(), entries: menu::app_entries(&entry) };
    {
        let controller = app.state::<PopoverController>();
        let mut open = controller.open();
        let Some(open) = open.as_mut().filter(|open| matches!(open.content, PopoverContent::Group { .. })) else {
            return false;
        };
        open.app = Some(entry);
        open.member_categories = Some(categories);
    }
    log_failure("show the app's menu", app.emit_to(POPOVER_WINDOW_LABEL, events::MEMBER_MENU, Some(menu)));
    true
}

/// The menu inside a group's small dock was put away (the small dock stays).
pub fn hide_member_menu(app: &AppHandle) {
    if let Some(open) = app.state::<PopoverController>().open().as_mut() {
        if matches!(open.content, PopoverContent::Group { .. }) {
            open.app = None;
            open.member_categories = None;
        }
    }
}

/// Opens the previews of an app's windows (only when it has some).
/// `flat_top`: the flat part of the dock's top edge, physical px; the
/// previews (a small dock standing on it) stay within it when they fit.
pub fn show_previews(
    app: &AppHandle,
    entry: DockApp,
    sources: Vec<DockApp>,
    active_window: isize,
    anchor_x: i32,
    bottom: i32,
    flat_top: Option<(i32, i32)>,
) {
    if sources.iter().all(|source| source.windows.is_empty()) {
        return;
    }
    if let Some(open) = app.state::<PopoverController>().open().as_ref() {
        // A menu wins over previews; the same previews stay as they are.
        let same_app = open.app.as_ref().is_some_and(|current| current.id == entry.id);
        if open.content.is_menu() || same_app {
            return;
        }
    }
    open_previews(app, entry, &sources, active_window, anchor_x, bottom, flat_top);
}

/// The windows of these apps as previews, each knowing its app.
fn preview_windows(sources: &[DockApp], active_window: isize) -> Vec<PreviewWindow> {
    sources
        .iter()
        .flat_map(|source| {
            source.windows.iter().map(|window| {
                let (width, height) = platform::window_frame_size(window.handle).unwrap_or((16, 10));
                PreviewWindow {
                    handle: window.handle,
                    title: window.title.clone(),
                    aspect: f64::from(width) / f64::from(height),
                    minimized: window.minimized,
                    active: window.handle == active_window,
                    executable: source.executable.clone(),
                }
            })
        })
        .collect()
}

/// `entry` is what the previews stand for (an app, or a group's stand-in);
/// `sources` the apps their windows come from.
fn open_previews(
    app: &AppHandle,
    entry: DockApp,
    sources: &[DockApp],
    active_window: isize,
    anchor_x: i32,
    bottom: i32,
    flat_top: Option<(i32, i32)>,
) {
    let windows = preview_windows(sources, active_window);
    let scale = popover_window(app).and_then(|window| window.scale_factor().ok()).unwrap_or(1.0);
    let max_width = flat_top.map(|(left, right)| f64::from(right - left) / scale);
    let content = PopoverContent::Previews { app: app_of(&entry), windows, max_width };
    open(app, content, Some(entry), anchor_x, bottom);
    // Set before the page reports its size, which places the window.
    if let Some(open) = app.state::<PopoverController>().open().as_mut() {
        open.flat_top = flat_top;
    }
}

/// The dock's apps changed. Previews of an app whose last window closed go
/// away; those of an app that lost or gained a window are drawn again, in
/// place (a closed window must not stay as a "minimised" card).
pub fn sync_previews(app: &AppHandle, apps: &[DockApp], active_window: isize) {
    enum Shown {
        Previews(DockApp),
        Group(String),
    }
    let shown = app.state::<PopoverController>().open().as_ref().and_then(|open| match &open.content {
        PopoverContent::Previews { windows, .. } => Some((
            Shown::Previews(open.app.clone()?),
            sorted_handles(windows),
            open.anchor_x,
            open.bottom,
            open.flat_top,
        )),
        PopoverContent::Group { id, members, .. } => {
            let windows: Vec<PreviewWindow> = members.iter().flat_map(|member| member.windows.clone()).collect();
            Some((Shown::Group(id.clone()), sorted_handles(&windows), open.anchor_x, open.bottom, open.flat_top))
        }
        _ => None,
    });
    let Some((shown, handles, anchor_x, bottom, flat_top)) = shown else { return };
    match shown {
        Shown::Previews(entry) => {
            let (stand_in, sources) = match super::group_of_key(apps, &entry.id) {
                Some((stand_in, members)) => (Some(stand_in), members),
                None => (apps.iter().find(|candidate| candidate.id == entry.id).cloned(), Vec::new()),
            };
            let Some(stand_in) = stand_in else { return close(app, false) };
            let sources = if sources.is_empty() { vec![stand_in.clone()] } else { sources };
            if sources.iter().all(|source| source.windows.is_empty()) {
                return close(app, false);
            }
            let now = sorted_handles(&preview_windows(&sources, active_window));
            if now != handles {
                open_previews(app, stand_in, &sources, active_window, anchor_x, bottom, flat_top);
            }
        }
        Shown::Group(group) => {
            let members: Vec<DockApp> =
                apps.iter().filter(|candidate| candidate.group.as_deref() == Some(group.as_str())).cloned().collect();
            if members.len() < 2 {
                return close(app, false);
            }
            let now = sorted_handles(&preview_windows(&members, active_window));
            if now != handles {
                show_group(app, &group, &members, active_window, anchor_x, bottom, flat_top);
            }
        }
    }
}

fn sorted_handles(windows: &[PreviewWindow]) -> Vec<isize> {
    let mut handles: Vec<isize> = windows.iter().map(|window| window.handle).collect();
    handles.sort_unstable();
    handles
}

fn open(app: &AppHandle, content: PopoverContent, entry: Option<DockApp>, anchor_x: i32, bottom: i32) {
    let controller = app.state::<PopoverController>();
    let generation = {
        let mut counter = controller.generation.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        *counter += 1;
        *counter
    };
    let previous = controller.open().take();
    if let Some(previous) = &previous {
        previous.thumbnails.iter().for_each(|&thumbnail| platform::unregister_thumbnail(thumbnail));
        // Previews replaced by a menu: the dock is whole again.
        let previews_leave = previous.content.stands_on_dock() && !content.stands_on_dock();
        if previews_leave {
            tell_dock_previews(app, false, (previous.anchor_x, previous.bottom));
        }
    }
    let previous_foreground = match &previous {
        Some(previous) => previous.previous_foreground,
        // Our own windows (the dock, the notch) are not where focus goes back to.
        None => Some(platform::foreground_window())
            .filter(|&window| platform::window_process(window) != std::process::id())
            .unwrap_or(0),
    };
    *controller.open() = Some(OpenPopover {
        content: content.clone(),
        app: entry,
        anchor_x,
        flat_top: None,
        bottom,
        rect: None,
        thumbnails: Vec::new(),
        previous_foreground,
        generation,
        member_categories: None,
    });
    log_failure(
        "fill the dock popover",
        app.emit_to(POPOVER_WINDOW_LABEL, events::CONTENT, (generation, Some(content))),
    );
}

/// The page re-sends nothing on its own: once loaded, it asks for what to show.
pub fn page_ready(app: &AppHandle) {
    let open = app.state::<PopoverController>().open().as_ref().map(|open| (open.generation, open.content.clone()));
    if let Some((generation, content)) = open {
        log_failure(
            "fill the dock popover",
            app.emit_to(POPOVER_WINDOW_LABEL, events::CONTENT, (generation, Some(content))),
        );
    } else if let Some(window) = popover_window(app) {
        // Loaded out of sight, it may stay so for long: it keeps little meanwhile.
        crate::webview_memory::rest_when_idle(&window);
    }
}

/// The page laid the content out: place the window above the app's icon,
/// show it, and put the live previews where the page wants them.
/// `float_width`: CSS px of what floats above a group's small dock (an app's
/// menu, a folder's fan), centred on it; the window widens for it, the small
/// dock keeps its place.
pub fn layout(
    app: &AppHandle,
    generation: u64,
    width: f64,
    height: f64,
    slots: Vec<PreviewSlot>,
    float_width: Option<f64>,
) {
    let Some(window) = popover_window(app) else {
        return;
    };
    let controller = app.state::<PopoverController>();
    // The popover opens on the screen of the dock it belongs to.
    let anchor = controller
        .open()
        .as_ref()
        .filter(|open| open.generation == generation)
        .map(|open| (open.anchor_x, open.bottom));
    let Some((anchor_x, anchor_bottom)) = anchor else {
        return;
    };
    let Some(monitor) = monitor_at(app, anchor_x, anchor_bottom) else {
        return;
    };
    let scale = monitor.scale_factor();
    let screen_left = monitor.position().x;
    let screen_top = monitor.position().y;
    let screen_right = screen_left + monitor.size().width as i32;
    let screen_bottom = screen_top + monitor.size().height as i32;
    let (rect, is_menu, previous_thumbnails) = {
        let mut open = controller.open();
        let Some(open) = open.as_mut().filter(|open| open.generation == generation) else {
            return;
        };
        if matches!(open.content, PopoverContent::Launcher { .. }) {
            // The Start panel is a stage over the whole screen; the dock is
            // raised above it once shown, so it stays lit and clickable.
            let rect = (screen_left, screen_top, screen_right, screen_bottom);
            open.rect = Some(rect);
            (rect, true, std::mem::take(&mut open.thumbnails))
        } else {
            let physical_width = (width * scale).round() as i32;
            let physical_height = (height * scale).round() as i32;
            let margin = (SCREEN_MARGIN * scale).round() as i32;
            let mut left = (open.anchor_x - physical_width / 2)
                .clamp(screen_left + margin, screen_right - margin - physical_width);
            // Previews stand on the dock's flat top edge, never on its rounded
            // corners. The window's side padding (WINDOW_PADDING in the page)
            // is outside their shoulders, hence the allowance.
            if let Some((flat_left, flat_right)) = open.flat_top {
                let allowance = (PREVIEW_WINDOW_PADDING * scale).round() as i32;
                let (min_left, max_right) = (flat_left - allowance, flat_right + allowance);
                if physical_width <= max_right - min_left {
                    left = left.clamp(min_left, max_right - physical_width);
                } else {
                    // Wider than the dock: centred on it, its neck flowing into
                    // the whole flat top edge (the page draws it centred).
                    left = ((flat_left + flat_right) / 2 - physical_width / 2)
                        .clamp(screen_left + margin, screen_right - margin - physical_width);
                }
            }
            // The previews are a small dock standing on the dock's top edge.
            let gap = if open.content.stands_on_dock() { 0.0 } else { GAP };
            let top = open.bottom - (gap * scale).round() as i32 - physical_height;
            let rect = (left, top, left + physical_width, top + physical_height);
            open.rect = Some(rect);
            (rect, open.content.is_menu(), std::mem::take(&mut open.thumbnails))
        }
    };
    previous_thumbnails.into_iter().for_each(platform::unregister_thumbnail);

    let (left, top, right, bottom) = rect;
    // The previews' window spans the dock's whole top edge (and more when the
    // card is wider): going from one app to the next, the card morphs inside it
    // while the window stays put. Only the card counts for the pointer.
    let span = controller
        .open()
        .as_ref()
        .filter(|open| open.generation == generation && open.content.stands_on_dock())
        .and_then(|open| open.flat_top);
    let (mut window_left, mut window_right) = match span {
        Some((flat_left, flat_right)) => {
            let allowance = (PREVIEW_WINDOW_PADDING * scale).round() as i32;
            ((flat_left - allowance).min(left).max(screen_left), (flat_right + allowance).max(right).min(screen_right))
        }
        None => (left, right),
    };
    // What floats above the small dock may be wider than it: the window takes it in.
    if let (Some(float_width), Some(_)) = (float_width, span) {
        let half = (float_width * scale / 2.0).round() as i32;
        let centre = (left + right) / 2;
        window_left = window_left.min(centre - half).max(screen_left);
        window_right = window_right.max(centre + half).min(screen_right);
    }
    let shift = f64::from(left - window_left) / scale;
    let window_height = {
        let mut tallest = controller.previews_height.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        *tallest = if span.is_some() { (*tallest).max(bottom - top) } else { 0 };
        if span.is_some() {
            *tallest
        } else {
            bottom - top
        }
    };
    let overlap = if span.is_some() { (STAND_OVERLAP * scale).round() as i32 } else { 0 };
    let window_height = window_height + overlap;
    let window_top = bottom + overlap - window_height;
    // The card stands at the window's bottom: a taller window pushes it down.
    let drop = f64::from(window_height - (bottom - top)) / scale;
    // A taller window grows first: its bottom edge goes below the dock's top
    // for a frame (hidden under the raised dock) rather than leaving a gap.
    let grows = span.is_some()
        && window.is_visible().unwrap_or(false)
        && window.outer_size().is_ok_and(|size| window_height > size.height as i32);
    if span.is_some() {
        log_failure("place the previews", app.emit_to(POPOVER_WINDOW_LABEL, events::SHIFT, (generation, shift)));
    }
    // Position first, then size: the window takes the target screen's DPI
    // when it moves, and a size set before would be rescaled by it.
    let size = PhysicalSize::new((window_right - window_left) as u32, window_height as u32);
    if grows {
        log_failure("size the dock popover", window.set_size(size));
        log_failure("place the dock popover", window.set_position(PhysicalPosition::new(window_left, window_top)));
    } else {
        log_failure("place the dock popover", window.set_position(PhysicalPosition::new(window_left, window_top)));
        log_failure("size the dock popover", window.set_size(size));
    }
    if !window.is_visible().unwrap_or(false) {
        // No Windows 11 border or rounded frame around what the page draws.
        platform::remove_window_frame(window_handle(&window));
        crate::webview_memory::wake(&window);
        log_failure("show the dock popover", window.show());
    }
    log_failure("keep the dock popover on top", window.set_always_on_top(true));
    let handle = window_handle(&window);
    // The dock stays above the Start panel's stage and the previews: its
    // icons, grown on hover, are never cut by them.
    let stands =
        controller.open().as_ref().is_some_and(|open| open.generation == generation && open.content.stands_on_dock());
    let raise_dock = !is_menu || stands || is_launcher(app);
    let docks = super::dock_handles(app);
    let arrange = move || {
        // A menu takes the keyboard (arrows, Enter, Escape) like any menu.
        if is_menu {
            platform::force_foreground(handle);
        }
        if raise_dock {
            docks.into_iter().for_each(platform::raise_window);
        }
    };
    log_failure("arrange the dock popover", app.run_on_main_thread(arrange));
    log_failure("tell the dock popover it shows", app.emit_to(POPOVER_WINDOW_LABEL, events::SHOWN, generation));
    if stands {
        tell_dock_previews(app, true, (anchor_x, anchor_bottom));
    }

    if slots.is_empty() {
        return;
    }
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(THUMBNAIL_DELAY);
        let controller = app.state::<PopoverController>();
        let mut open = controller.open();
        let Some(open) = open.as_mut().filter(|open| open.generation == generation) else {
            return;
        };
        for slot in slots {
            let destination = (
                ((slot.left + shift) * scale).round() as i32,
                ((slot.top + drop) * scale).round() as i32,
                ((slot.left + shift + slot.width) * scale).round() as i32,
                ((slot.top + drop + slot.height) * scale).round() as i32,
            );
            match platform::register_thumbnail(handle, slot.handle) {
                Ok(thumbnail) => {
                    log_failure("place a preview", platform::place_thumbnail(thumbnail, destination));
                    open.thumbnails.push(thumbnail);
                }
                Err(error) => log::debug!("{error}"),
            }
        }
    });
}

/// Closes the popover. `restore_focus`: give the keyboard back to the app
/// that had it before the menu (Escape, a click elsewhere).
pub fn close(app: &AppHandle, restore_focus: bool) {
    let controller = app.state::<PopoverController>();
    let Some(open) = controller.open().take() else {
        return;
    };
    // Whatever closes the popover, a group waiting for the volume bar is forgotten.
    *controller.resume_group.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = None;
    let is_launcher = matches!(open.content, PopoverContent::Launcher { .. });
    let exit = match open.content {
        PopoverContent::Launcher { .. } => Some(LAUNCHER_EXIT),
        PopoverContent::Previews { .. } | PopoverContent::Group { .. } | PopoverContent::StackGroup { .. } => {
            Some(PREVIEWS_EXIT)
        }
        PopoverContent::Stack { .. } => Some(STACK_EXIT),
        _ => None,
    };
    if let Some(key) = open.content.toggle_key() {
        *controller.item_closed.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some((key, Instant::now()));
    }
    if is_launcher {
        *controller.launcher_closed_at.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(Instant::now());
    }
    open.thumbnails.iter().for_each(|&thumbnail| platform::unregister_thumbnail(thumbnail));
    let Some(window) = popover_window(app) else { return };
    let own = window_handle(&window);
    let can_restore = open.previous_foreground != 0;
    if restore_focus && can_restore && open.content.is_menu() && platform::foreground_window() == own {
        platform::restore_foreground(open.previous_foreground);
    }
    if open.content.stands_on_dock() {
        tell_dock_previews(app, false, (open.anchor_x, open.bottom));
    }
    let Some(exit) = exit else {
        log_failure("hide the dock popover", window.hide());
        crate::webview_memory::rest_when_idle(&window);
        clear(app, open.generation);
        return;
    };
    // The Start panel fades out, the previews sink into the dock, first; the
    // window hides once the page shows nothing (no stale frame next time).
    // Never make it click-through meanwhile: that turns it into a layered
    // window, which Windows then backs with a translucent, rounded card.
    log_failure("close the dock popover", app.emit_to(POPOVER_WINDOW_LABEL, events::CLOSING, open.generation));
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(exit);
        // Something else opened meanwhile: it owns the window now.
        if app.state::<PopoverController>().open().is_some() {
            return;
        }
        log_failure("hide the dock popover", window.hide());
        crate::webview_memory::rest_when_idle(&window);
        *app.state::<PopoverController>().previews_height.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = 0;
        clear(&app, open.generation);
    });
}

/// The dock draws itself as one piece with the previews standing on it: the
/// one whose screen holds the point the previews rest on.
fn tell_dock_previews(app: &AppHandle, shown: bool, (anchor_x, bottom): (i32, i32)) {
    let label = super::label_at(app, anchor_x, bottom);
    let sent = app.emit_to(label.as_str(), super::events::PREVIEWS, shown);
    log_failure("tell the dock about its previews", sent);
}

fn clear(app: &AppHandle, generation: u64) {
    log_failure(
        "clear the dock popover",
        app.emit_to(POPOVER_WINDOW_LABEL, events::CONTENT, (generation, None::<PopoverContent>)),
    );
}

/// The Start button's right-click menu, above the button.
pub fn show_start_menu(app: &AppHandle, anchor_x: i32, bottom: i32) {
    open(app, PopoverContent::Start, None, anchor_x, bottom);
}

/// The screen behind the Start panel is captured this many times smaller
/// (GDI averages it), then blurred by a pixel: a light veil, the windows
/// behind still recognisable, ready in a few milliseconds.
const LAUNCHER_CAPTURE_DOWNSCALE: i32 = 6;
const LAUNCHER_BACKDROP_BLUR: u32 = 1;
/// Behind the glass (Mica, Acrylic): the same capture, smaller and frosted.
const LAUNCHER_FROST_DOWNSCALE: u32 = 3;
const LAUNCHER_FROST_BLUR: u32 = 3;

/// How the Start panel looks, from the dock's settings.
#[derive(Debug, Clone, Copy)]
pub struct LauncherLooks {
    pub show_phone: bool,
    /// Dim and lightly blur the screen behind it.
    pub backdrop: bool,
    /// The dock's material shows the screen frosted behind the glass.
    pub frosted: bool,
}

/// The screen behind the Start panel, small: the lightly blurred stage and
/// the frost behind the glass, each only when asked for.
fn launcher_backdrop(rect: ScreenRect, looks: LauncherLooks) -> LauncherBackdrop {
    if !looks.backdrop && !looks.frosted {
        return LauncherBackdrop { dim: false, stage: None, frost: None };
    }
    let width = (rect.2 - rect.0) / LAUNCHER_CAPTURE_DOWNSCALE;
    let height = (rect.3 - rect.1) / LAUNCHER_CAPTURE_DOWNSCALE;
    let capture = platform::capture_screen_scaled_rgba(rect, width, height)
        .map_err(|error| log::debug!("No backdrop for the Start panel: {error}"))
        .ok();
    let image = |wanted: bool, factor, radius| {
        let (pixels, width, height) = capture.as_ref().filter(|_| wanted)?;
        crate::backdrop::blurred_data_url(pixels, *width, *height, factor, radius)
            .map_err(|error| log::debug!("Cannot prepare the Start panel's backdrop: {error}"))
            .ok()
    };
    LauncherBackdrop {
        dim: looks.backdrop,
        stage: image(looks.backdrop, 1, LAUNCHER_BACKDROP_BLUR),
        frost: image(looks.frosted, LAUNCHER_FROST_DOWNSCALE, LAUNCHER_FROST_BLUR),
    }
}

/// L8's Start panel, over the whole screen: the screen behind is captured
/// first (the panel would capture itself), small and fast, so the panel and
/// its backdrop appear together. Reads the registry: off the main thread.
pub fn show_launcher(app: &AppHandle, anchor_x: i32, bottom: i32, looks: LauncherLooks) {
    // The panel covers the screen of the dock whose Start button was pressed.
    let Some(monitor) = monitor_at(app, anchor_x, bottom) else { return };
    let (left, top) = (monitor.position().x, monitor.position().y);
    let rect = (left, top, left + monitor.size().width as i32, top + monitor.size().height as i32);
    let backdrop = launcher_backdrop(rect, looks);
    let dock_height = f64::from((rect.3 - bottom).max(0)) / monitor.scale_factor();
    let overview = crate::start::overview(app);
    let content = PopoverContent::Launcher { overview, show_phone: looks.show_phone, dock_height, backdrop };
    open(app, content, None, anchor_x, bottom);
}

/// A stack's fan, above the icon it was opened from.
pub fn show_stack(
    app: &AppHandle,
    anchor_x: i32,
    bottom: i32,
    name: String,
    path: String,
    entries: Vec<super::stacks::StackEntry>,
) {
    open(app, PopoverContent::Stack { name, path, entries }, None, anchor_x, bottom);
}

/// The virtual desktops, read when the menu opens (Explorer records them).
pub fn show_desktops(app: &AppHandle, anchor_x: i32, bottom: i32) {
    let desktops = platform::virtual_desktops();
    let views = desktops
        .names
        .into_iter()
        .enumerate()
        .map(|(index, name)| DesktopView { name, current: index == desktops.current })
        .collect();
    open(app, PopoverContent::Desktops { desktops: views }, None, anchor_x, bottom);
}

pub fn run_start_action(app: &AppHandle, action: StartAction) {
    close(app, false);
    start_menu::run(action);
}

/// Closes the window previews, and only them (a menu stays): the pointer
/// went to a part of the dock with no previews, or the volume needs the room.
pub fn hide_previews(app: &AppHandle) {
    let showing_previews = app
        .state::<PopoverController>()
        .open()
        .as_ref()
        .is_some_and(|open| matches!(open.content, PopoverContent::Previews { .. } | PopoverContent::Label { .. }));
    if showing_previews {
        close(app, false);
    }
}

/// The Start panel was closed a moment ago: by the very press whose click
/// is now asking to open it again.
pub fn launcher_just_closed(app: &AppHandle) -> bool {
    let closed_at =
        *app.state::<PopoverController>().launcher_closed_at.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    closed_at.is_some_and(|closed_at| closed_at.elapsed() < LAUNCHER_TOGGLE_WINDOW)
}

/// The popover of this stack (its folder) or group (`group:<id>`) is open: a
/// second click on its icon closes it.
pub fn is_item_open(app: &AppHandle, key: &str) -> bool {
    app.state::<PopoverController>()
        .open()
        .as_ref()
        .is_some_and(|open| open.content.toggle_key().as_deref() == Some(key))
}

/// The popover of this item was closed a moment ago: by the very press whose
/// click is now asking to open it again.
pub fn item_just_closed(app: &AppHandle, key: &str) -> bool {
    let closed =
        app.state::<PopoverController>().item_closed.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).clone();
    closed.is_some_and(|(closed_key, at)| closed_key == key && at.elapsed() < LAUNCHER_TOGGLE_WINDOW)
}

/// What the open context menu is about.
pub fn current_item_target(app: &AppHandle) -> Option<ItemTarget> {
    app.state::<PopoverController>().open().as_ref().and_then(|open| match &open.content {
        PopoverContent::ItemMenu { target, .. } => Some(target.clone()),
        _ => None,
    })
}

/// Where the open popover stands: the icon's centre and the top of the dock, physical px.
pub fn current_anchor(app: &AppHandle) -> Option<(i32, i32)> {
    app.state::<PopoverController>().open().as_ref().map(|open| (open.anchor_x, open.bottom))
}

/// The name of an icon, floating above it (one that has no previews to show it).
pub fn show_label(app: &AppHandle, anchor_x: i32, bottom: i32, text: String) {
    // Only on a quiet dock: a menu, previews or a fan are never replaced by a name.
    let busy = app
        .state::<PopoverController>()
        .open()
        .as_ref()
        .is_some_and(|open| !matches!(open.content, PopoverContent::Label { .. }));
    if busy {
        return;
    }
    open(app, PopoverContent::Label { text }, None, anchor_x, bottom);
}

/// Takes the floating name away.
pub fn hide_label(app: &AppHandle) {
    let showing = app
        .state::<PopoverController>()
        .open()
        .as_ref()
        .is_some_and(|open| matches!(open.content, PopoverContent::Label { .. }));
    if showing {
        close(app, false);
    }
}

/// A context menu of a stack or a group.
pub fn show_item_menu(
    app: &AppHandle,
    anchor_x: i32,
    bottom: i32,
    target: ItemTarget,
    title: String,
    entries: Vec<ItemAction>,
) {
    open(app, PopoverContent::ItemMenu { target, title, entries }, None, anchor_x, bottom);
}

/// A group's small dock, as the page reads it: its apps with their windows.
pub fn group_members(members: &[DockApp], active_window: isize) -> Vec<GroupMember> {
    members
        .iter()
        .map(|entry| GroupMember {
            app: app_of(entry),
            windows: preview_windows(std::slice::from_ref(entry), active_window),
            active: entry.active,
        })
        .collect()
}

/// A group's small dock standing on the dock (see `show_previews` for `flat_top`).
pub fn show_group(
    app: &AppHandle,
    group: &str,
    members: &[DockApp],
    active_window: isize,
    anchor_x: i32,
    bottom: i32,
    flat_top: Option<(i32, i32)>,
) {
    let scale = popover_window(app).and_then(|window| window.scale_factor().ok()).unwrap_or(1.0);
    let max_width = flat_top.map(|(left, right)| f64::from(right - left) / scale);
    let content =
        PopoverContent::Group { id: group.to_string(), members: group_members(members, active_window), max_width };
    open(app, content, None, anchor_x, bottom);
    if let Some(open) = app.state::<PopoverController>().open().as_mut() {
        open.flat_top = flat_top;
    }
}

/// A group of stacks' small dock (see `show_previews` for `flat_top`).
pub fn show_stack_group(
    app: &AppHandle,
    group: &str,
    stacks: Vec<crate::settings::StackFolder>,
    anchor_x: i32,
    bottom: i32,
    flat_top: Option<(i32, i32)>,
) {
    let scale = popover_window(app).and_then(|window| window.scale_factor().ok()).unwrap_or(1.0);
    let max_width = flat_top.map(|(left, right)| f64::from(right - left) / scale);
    open(app, PopoverContent::StackGroup { id: group.to_string(), stacks, max_width }, None, anchor_x, bottom);
    if let Some(open) = app.state::<PopoverController>().open().as_mut() {
        open.flat_top = flat_top;
    }
}

/// What it takes to bring a group's small dock back after the volume bar.
#[derive(Debug, Clone)]
pub struct ResumeGroup {
    pub group: String,
    /// A group of stacks rather than of apps.
    pub stacks: bool,
    pub anchor_x: i32,
    pub bottom: i32,
    pub flat_top: Option<(i32, i32)>,
    at: Instant,
}

/// The volume bar needs the room: an open group's small dock goes, and
/// `take_resume_group` hands it back once the bar is done.
pub fn suspend_group(app: &AppHandle) {
    let controller = app.state::<PopoverController>();
    let saved = controller.open().as_ref().and_then(|open| match &open.content {
        PopoverContent::Group { id, .. } | PopoverContent::StackGroup { id, .. } => Some(ResumeGroup {
            group: id.clone(),
            stacks: matches!(open.content, PopoverContent::StackGroup { .. }),
            anchor_x: open.anchor_x,
            bottom: open.bottom,
            flat_top: open.flat_top,
            at: Instant::now(),
        }),
        _ => None,
    });
    let Some(saved) = saved else { return };
    close(app, false);
    *controller.resume_group.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(saved);
}

/// The group to bring back after the volume bar, if one gave way a moment ago
/// and nothing else has opened or closed since.
pub fn take_resume_group(app: &AppHandle) -> Option<ResumeGroup> {
    let saved =
        app.state::<PopoverController>().resume_group.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).take();
    saved.filter(|saved| saved.at.elapsed() < RESUME_GROUP_WINDOW)
}

/// The Start panel is open (a second press on Start closes it).
pub fn is_launcher(app: &AppHandle) -> bool {
    app.state::<PopoverController>()
        .open()
        .as_ref()
        .is_some_and(|open| matches!(open.content, PopoverContent::Launcher { .. }))
}

/// The popover opened above a point the predicate accepts: which dock (which
/// screen) it belongs to, since one popover window serves every dock.
pub fn anchored_on(app: &AppHandle, holds: impl Fn(i32, i32) -> bool) -> bool {
    app.state::<PopoverController>().open().as_ref().is_some_and(|open| holds(open.anchor_x, open.bottom))
}

/// The screen holding a point just above the dock's bar (the primary one when none does).
fn monitor_at(app: &AppHandle, x: i32, y: i32) -> Option<tauri::Monitor> {
    app.monitor_from_point(f64::from(x), f64::from(y - 1))
        .ok()
        .flatten()
        .or_else(|| app.primary_monitor().ok().flatten())
}

/// The open popover stands on the dock (previews, a group's small dock).
pub fn stands_on_dock_open(app: &AppHandle) -> bool {
    app.state::<PopoverController>().open().as_ref().is_some_and(|open| open.content.stands_on_dock())
}

/// What the popover is opened on, and whether it is a menu.
pub fn current(app: &AppHandle) -> Option<(Option<DockApp>, bool, Option<ScreenRect>)> {
    app.state::<PopoverController>().open().as_ref().map(|open| (open.app.clone(), open.content.is_menu(), open.rect))
}

/// A jump list item picked in the menu.
pub fn launch_jump_item(app: &AppHandle, category: usize, item: usize) {
    let picked = app.state::<PopoverController>().open().as_ref().and_then(|open| match &open.content {
        PopoverContent::Menu { categories, .. } => {
            categories.get(category).and_then(|category| category.items.get(item)).cloned()
        }
        PopoverContent::Group { .. } => {
            open.member_categories.as_ref()?.get(category).and_then(|category| category.items.get(item)).cloned()
        }
        PopoverContent::Previews { .. }
        | PopoverContent::StackGroup { .. }
        | PopoverContent::ItemMenu { .. }
        | PopoverContent::Label { .. }
        | PopoverContent::Start
        | PopoverContent::Desktops { .. }
        | PopoverContent::Stack { .. }
        | PopoverContent::Launcher { .. } => None,
    });
    close(app, false);
    if let Some(item) = picked {
        jump_list::launch(&item);
    }
}
