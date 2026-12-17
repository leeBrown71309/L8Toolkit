//! Runtime status surfaced in the settings window.

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::hotkey::{HotkeyAction, HotkeyState};
use crate::search::SearchService;
use crate::window_effects;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppStatus {
    pub hotkey_error: Option<String>,
    /// Same for the desktop widgets' shortcut.
    pub desktop_hotkey_error: Option<String>,
    pub apps_indexed: usize,
    pub files_indexed: usize,
    pub indexing_files: bool,
    pub version: String,
    /// The development copy (`bun run app:dev`), not an installed release.
    pub dev_build: bool,
    /// The window effects are on but do not work on this Windows.
    pub window_effects_unavailable: bool,
}

pub fn current(app: &AppHandle) -> AppStatus {
    let search = app.state::<SearchService>();
    AppStatus {
        hotkey_error: app.state::<HotkeyState>().last_error(HotkeyAction::Spotlight),
        desktop_hotkey_error: app.state::<HotkeyState>().last_error(HotkeyAction::DesktopWidgets),
        apps_indexed: search.app_count(),
        files_indexed: search.file_count(),
        indexing_files: search.is_indexing_files(),
        version: app.package_info().version.to_string(),
        dev_build: cfg!(debug_assertions),
        window_effects_unavailable: window_effects::is_unavailable(app),
    }
}
