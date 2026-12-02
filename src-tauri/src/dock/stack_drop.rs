//! Folders dragged from a file manager onto the dock become stacks.
//!
//! The dock's WebView2 cannot take file drops (see `platform::DropZone`), so
//! a native drop window is laid over the dock while a drag comes in: the
//! button went down elsewhere and the pointer reached the dock with it still
//! held. With the dock folded away (auto-hide) it is laid along the screen's
//! bottom edge instead, and a drag that carries folders brings the dock in.

use std::path::Path;
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};

use super::geometry::DockGeometry;
use super::{events, log_failure, set_revealed, DockController};
use crate::platform::{DropZone, DropZoneEvent, ScreenRect};
use crate::settings::{SettingsStore, StackFolder};
use crate::settings_sync;

/// The drop window stays this many pointer ticks after the button is released,
/// so the drop is delivered before it goes away.
const LINGER_TICKS: u32 = 10;
/// And is put back on top this often while the drag goes on (the dock rises).
const RAISE_EVERY_TICKS: u32 = 6;
/// Logical depth of the strip laid along the bottom edge while the dock is folded away.
const EDGE_STRIP_DEPTH_FACTOR: i32 = 4;

/// The drop window shared by every dock, and the dock it is laid over now.
pub struct DockDrop {
    zone: DropZone,
    owner: Mutex<Option<String>>,
}

impl DockDrop {
    fn owner(&self) -> Option<String> {
        self.owner.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).clone()
    }

    fn set_owner(&self, label: Option<String>) {
        *self.owner.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = label;
    }
}

/// Creates the shared drop window. Without it (an unsupported platform) the
/// docks simply do not take folders.
pub fn start(app: &AppHandle) {
    let handle = app.clone();
    match DropZone::start("dock-drop-zone", Box::new(move |event| on_event(&handle, event))) {
        Ok(zone) => {
            app.manage(DockDrop { zone, owner: Mutex::new(None) });
        }
        Err(error) => log::warn!("Folders cannot be dropped on the dock: {error}"),
    }
}

/// Where the drop window goes: over the bar, or along the bottom edge when
/// the dock is folded away.
fn zone_rect(geometry: &DockGeometry, revealed: bool) -> ScreenRect {
    if revealed {
        geometry.bar
    } else {
        let screen = geometry.screen;
        (screen.0, screen.3 - geometry.edge_depth * EDGE_STRIP_DEPTH_FACTOR, screen.2, screen.3)
    }
}

/// What one dock remembers of the button and of its drop window.
#[derive(Default)]
pub struct DropWatch {
    was_down: bool,
    /// The button went down outside the dock's drop area and is still held.
    dragging_in: bool,
    shown: bool,
    shown_ticks: u32,
    released_ticks: u32,
}

/// One pass of the pointer logic for the drop window of one dock.
pub fn follow(
    app: &AppHandle,
    label: &str,
    geometry: &DockGeometry,
    revealed: bool,
    cursor: (i32, i32),
    button_down: bool,
    watch: &mut DropWatch,
) {
    let Some(drop) = app.try_state::<DockDrop>() else {
        return;
    };
    let (x, y) = cursor;
    let in_area = if revealed { geometry.is_over_dock(x, y, false) } else { geometry.is_at_bottom_edge(x, y) };
    if button_down && !watch.was_down {
        watch.dragging_in = !in_area;
    }
    watch.was_down = button_down;

    if button_down {
        watch.released_ticks = 0;
        if !watch.shown && watch.dragging_in && in_area && drop.owner().is_none() {
            watch.shown = true;
            watch.shown_ticks = 0;
            drop.set_owner(Some(label.to_string()));
            let (left, top, right, bottom) = zone_rect(geometry, revealed);
            log::debug!("A drag reached the {label} dock: drop zone shown");
            drop.zone.show(left, top, right - left, bottom - top);
        } else if watch.shown {
            watch.shown_ticks += 1;
            if watch.shown_ticks.is_multiple_of(RAISE_EVERY_TICKS) {
                drop.zone.raise();
            }
        }
        return;
    }
    watch.dragging_in = false;
    if watch.shown {
        watch.released_ticks += 1;
        if watch.released_ticks >= LINGER_TICKS {
            watch.shown = false;
            log::debug!("Drag over: the {label} dock's drop zone hidden");
            drop.zone.hide();
            drop.set_owner(None);
        }
    }
}

fn on_event(app: &AppHandle, event: DropZoneEvent) {
    let Some(drop) = app.try_state::<DockDrop>() else {
        return;
    };
    let Some(label) = drop.owner() else {
        return;
    };
    match event {
        DropZoneEvent::Enter(paths) => {
            let folders = paths.iter().any(|path| Path::new(path).is_dir());
            log_failure("tell the dock a folder is over it", app.emit_to(label.as_str(), events::FOLDER_DRAG, folders));
            if !folders {
                return;
            }
            // Folded away: the dock comes in, and the drop window covers it.
            let geometry = app.state::<DockController>().docks().get(&label).and_then(|state| state.geometry);
            if let Some(geometry) = geometry {
                set_revealed(app, &label, true);
                let (left, top, right, bottom) = zone_rect(&geometry, true);
                drop.zone.show(left, top, right - left, bottom - top);
            }
        }
        DropZoneEvent::Leave => {
            log_failure("tell the dock the drag left", app.emit_to(label.as_str(), events::FOLDER_DRAG, false));
        }
        DropZoneEvent::Drop(paths) => {
            log_failure("tell the dock the drag ended", app.emit_to(label.as_str(), events::FOLDER_DRAG, false));
            add_folders(app, &paths);
        }
    }
}

/// The folders among the dropped paths join the dock's stacks.
fn add_folders(app: &AppHandle, paths: &[String]) {
    let folders: Vec<StackFolder> = paths
        .iter()
        .map(Path::new)
        .filter(|path| path.is_dir())
        .map(|path| {
            let name = path.file_name().map_or_else(|| path.to_string_lossy(), |name| name.to_string_lossy());
            StackFolder::new(path.to_string_lossy(), name)
        })
        .collect();
    if folders.is_empty() {
        return;
    }
    let mut next = app.state::<SettingsStore>().get();
    next.dock.stacks.extend(folders);
    if let Err(error) = settings_sync::apply(app, next) {
        log::warn!("Cannot add the dropped folders as stacks: {error}");
    }
}
