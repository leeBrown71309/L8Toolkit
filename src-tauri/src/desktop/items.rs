//! What lies on the user's Desktop, offered as groups by "Tidy my desktop".
//! Read only: the files stay where they are.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::dock::is_hidden;

/// Extensions that start something rather than open a document.
const APP_EXTENSIONS: [&str; 5] = ["lnk", "url", "exe", "appref-ms", "bat"];
/// Extensions Explorer never shows.
const SILENT_EXTENSIONS: [&str; 3] = ["lnk", "url", "appref-ms"];

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DesktopItemKind {
    App,
    Folder,
    File,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopItem {
    pub name: String,
    pub path: String,
    pub kind: DesktopItemKind,
}

fn describe(path: &Path, is_dir: bool) -> Option<DesktopItem> {
    let file_name = path.file_name()?.to_string_lossy().into_owned();
    if file_name.starts_with('.') || file_name.eq_ignore_ascii_case("desktop.ini") {
        return None;
    }
    let extension = path.extension().map(|extension| extension.to_string_lossy().to_lowercase()).unwrap_or_default();
    let kind = if is_dir {
        DesktopItemKind::Folder
    } else if APP_EXTENSIONS.contains(&extension.as_str()) {
        DesktopItemKind::App
    } else {
        DesktopItemKind::File
    };
    let name = if !is_dir && SILENT_EXTENSIONS.contains(&extension.as_str()) {
        path.file_stem()?.to_string_lossy().into_owned()
    } else {
        file_name
    };
    Some(DesktopItem { name, path: path.to_string_lossy().into_owned(), kind })
}

fn folder_items(folder: &Path) -> Vec<DesktopItem> {
    let reader = match fs::read_dir(folder) {
        Ok(reader) => reader,
        Err(error) => {
            log::warn!("Cannot read {}: {error}", folder.display());
            return Vec::new();
        }
    };
    reader
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let metadata = entry.metadata().ok()?;
            if is_hidden(&metadata) {
                return None;
            }
            describe(&entry.path(), metadata.is_dir())
        })
        .collect()
}

/// The user's Desktop and the one shared by every user, as Explorer shows
/// them together. Blocking: call it off the main thread.
pub fn desktop_items(app: &AppHandle) -> Vec<DesktopItem> {
    let own = app.path().desktop_dir().ok();
    let shared = std::env::var_os("PUBLIC").map(|public| PathBuf::from(public).join("Desktop"));
    let mut items: Vec<DesktopItem> =
        own.into_iter().chain(shared).filter(|folder| folder.is_dir()).flat_map(|it| folder_items(&it)).collect();
    items.sort_by_key(|item| (item.kind, item.name.to_lowercase()));
    items.dedup_by(|left, right| left.kind == right.kind && left.name.eq_ignore_ascii_case(&right.name));
    items
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn items_are_named_as_explorer_shows_them() {
        let described = |path: &str, is_dir| describe(Path::new(path), is_dir).map(|item| (item.name, item.kind));
        assert_eq!(described("/d/Figma.lnk", false), Some(("Figma".to_string(), DesktopItemKind::App)));
        assert_eq!(described("/d/setup.exe", false), Some(("setup.exe".to_string(), DesktopItemKind::App)));
        assert_eq!(described("/d/Notes.txt", false), Some(("Notes.txt".to_string(), DesktopItemKind::File)));
        assert_eq!(described("/d/Photos.lnk", true), Some(("Photos.lnk".to_string(), DesktopItemKind::Folder)));
        assert_eq!(described("/d/desktop.ini", false), None);
    }
}
