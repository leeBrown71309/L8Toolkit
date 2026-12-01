//! An app's jump list, as the Windows taskbar shows it on right-click: its
//! tasks, its own categories, and its pinned and recent items.
//!
//! Windows has no public API to read jump lists, but it keeps them in two
//! files per app in `%APPDATA%\Microsoft\Windows\Recent`, named after a
//! checksum of the app's AppUserModelID:
//! - `CustomDestinations\<hash>.customDestinations-ms`: what the app declared
//!   (tasks, its own categories), as serialized shell links (decoded by
//!   Windows itself in the platform layer);
//! - `AutomaticDestinations\<hash>.automaticDestinations-ms`: a compound file
//!   whose `DestList` stream lists the recent and pinned items.
//!
//! This module holds the pure parts (checksum, `DestList` layout, choosing
//! the app's files), unit tested; the platform layer reads the files.

use std::path::PathBuf;
use std::sync::OnceLock;

use serde::Serialize;

use crate::platform::{self, RawJumpCategory, ShellLinkInfo};

/// CRC-64 (ECMA-182, reflected) of the uppercased id in UTF-16: the name of
/// the app's jump list files. Verified against real files on Windows 11.
pub fn app_id_hash(app_id: &str) -> String {
    const POLYNOMIAL: u64 = 0x92C6_4265_D321_39A4;
    let mut crc = u64::MAX;
    for unit in app_id.to_uppercase().encode_utf16() {
        for byte in unit.to_le_bytes() {
            crc ^= u64::from(byte);
            for _ in 0..8 {
                crc = if crc & 1 == 1 { (crc >> 1) ^ POLYNOMIAL } else { crc >> 1 };
            }
        }
    }
    format!("{crc:x}")
}

/// The ids Windows may have filed an app's jump list under, most specific
/// first: the window's own id, the package's (Store and MSIX apps), then the
/// executable's path as is and with its known folder written as a GUID
/// (`{6D809377-…}\Vivaldi\vivaldi.exe` for Program Files).
pub fn app_id_candidates(
    window_id: Option<&str>,
    package_id: Option<&str>,
    executable: Option<&str>,
    known_folders: &[(String, String)],
) -> Vec<String> {
    let mut candidates: Vec<String> = Vec::new();
    candidates.extend(window_id.map(str::to_string));
    candidates.extend(package_id.map(str::to_string));
    if let Some(path) = executable {
        candidates.push(path.to_string());
        let lowered = path.to_lowercase();
        for (guid, root) in known_folders {
            let root = root.trim_end_matches('\\');
            if !root.is_empty() && lowered.starts_with(&format!("{}\\", root.to_lowercase())) {
                candidates.push(format!("{guid}{}", &path[root.len()..]));
            }
        }
    }
    candidates.dedup();
    candidates
}

/// One item of the `DestList` stream.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DestListEntry {
    /// A file path, a folder, or a URL (browsers).
    pub path: String,
    /// Position among the pinned items, or None when only recent.
    pub pinned_at: Option<u32>,
}

/// Fixed part of an entry before its path (format versions 3 and later,
/// Windows 10 and 11): checksum, four GUIDs, host name, ids, times, pin.
const ENTRY_HEADER: usize = 130;
const PIN_OFFSET: usize = 108;
const PATH_LENGTH_OFFSET: usize = 128;
/// After the path, versions 3+ store 4 more bytes.
const ENTRY_TRAILER: usize = 4;
const HEADER: usize = 32;
/// Windows 7's layout differs (no trailer, shorter header): not read.
const FIRST_SUPPORTED_VERSION: u32 = 3;

fn read_u16(bytes: &[u8], offset: usize) -> Option<u16> {
    bytes.get(offset..offset + 2).map(|slice| u16::from_le_bytes([slice[0], slice[1]]))
}

fn read_u32(bytes: &[u8], offset: usize) -> Option<u32> {
    bytes.get(offset..offset + 4).map(|slice| u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

/// Reads the entries of a `DestList` stream, most recent first; stops at the
/// first malformed entry rather than guessing.
pub fn parse_dest_list(bytes: &[u8]) -> Vec<DestListEntry> {
    let (Some(version), Some(count)) = (read_u32(bytes, 0), read_u32(bytes, 4)) else {
        return Vec::new();
    };
    if version < FIRST_SUPPORTED_VERSION {
        return Vec::new();
    }
    let mut entries = Vec::new();
    let mut offset = HEADER;
    for _ in 0..count {
        let (Some(pin), Some(length)) =
            (read_u32(bytes, offset + PIN_OFFSET), read_u16(bytes, offset + PATH_LENGTH_OFFSET))
        else {
            break;
        };
        let start = offset + ENTRY_HEADER;
        let end = start + usize::from(length) * 2;
        let Some(raw) = bytes.get(start..end) else {
            break;
        };
        let units: Vec<u16> = raw.as_chunks::<2>().0.iter().map(|pair| u16::from_le_bytes(*pair)).collect();
        let pinned_at = (pin != u32::MAX).then_some(pin);
        entries.push(DestListEntry { path: String::from_utf16_lossy(&units), pinned_at });
        offset = end + ENTRY_TRAILER;
    }
    entries
}

/// Something the user can pick in a jump list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JumpItem {
    pub title: String,
    /// What launching it opens: a program (tasks), a file, a folder or a URL.
    pub target: String,
    #[serde(skip)]
    pub arguments: String,
    #[serde(skip)]
    pub working_directory: String,
    /// What its icon is read from (a path), when it has one.
    pub icon: Option<String>,
    /// A line between tasks rather than an item.
    pub separator: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum JumpCategoryKind {
    Pinned,
    /// An app's own category ("Recent conversations"), named by it.
    Custom,
    Recent,
    Frequent,
    Tasks,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JumpCategory {
    pub kind: JumpCategoryKind,
    /// The app's name for a custom category.
    pub name: Option<String>,
    pub items: Vec<JumpItem>,
}

/// At most this many items per category, as on the taskbar.
pub const ITEMS_PER_CATEGORY: usize = 8;

/// The jump list the menu shows: pinned items first, then the app's
/// categories, recent items (unless the app shows its own), then tasks.
pub fn assemble(dest_list: &[DestListEntry], custom: Vec<JumpCategory>, shows_recent: bool) -> Vec<JumpCategory> {
    let item = |entry: &DestListEntry| JumpItem {
        title: display_name(&entry.path),
        target: entry.path.clone(),
        arguments: String::new(),
        working_directory: String::new(),
        icon: Some(entry.path.clone()),
        separator: false,
    };
    let mut pinned: Vec<&DestListEntry> = dest_list.iter().filter(|entry| entry.pinned_at.is_some()).collect();
    pinned.sort_by_key(|entry| entry.pinned_at);
    let recent: Vec<JumpItem> =
        dest_list.iter().filter(|entry| entry.pinned_at.is_none()).take(ITEMS_PER_CATEGORY).map(item).collect();

    let mut categories = Vec::new();
    if !pinned.is_empty() {
        categories.push(JumpCategory {
            kind: JumpCategoryKind::Pinned,
            name: None,
            items: pinned.into_iter().map(item).collect(),
        });
    }
    let (tasks, others): (Vec<JumpCategory>, Vec<JumpCategory>) =
        custom.into_iter().partition(|category| category.kind == JumpCategoryKind::Tasks);
    for mut category in others {
        category.items.truncate(ITEMS_PER_CATEGORY);
        // Known categories are placeholders for the automatic list.
        if matches!(category.kind, JumpCategoryKind::Recent | JumpCategoryKind::Frequent) {
            continue;
        }
        if !category.items.is_empty() {
            categories.push(category);
        }
    }
    if shows_recent && !recent.is_empty() {
        categories.push(JumpCategory { kind: JumpCategoryKind::Recent, name: None, items: recent });
    }
    categories.extend(tasks.into_iter().filter(|category| !category.items.is_empty()));
    categories
}

/// "C:\\Docs\\Plan.pdf" → "Plan.pdf"; URLs stay whole but lose their scheme.
pub fn display_name(path: &str) -> String {
    if let Some(rest) = path.split_once("://").map(|(_, rest)| rest) {
        return rest.trim_end_matches('/').to_string();
    }
    path.trim_end_matches('\\').rsplit(['\\', '/']).next().filter(|name| !name.is_empty()).unwrap_or(path).to_string()
}

impl From<ShellLinkInfo> for JumpItem {
    fn from(link: ShellLinkInfo) -> Self {
        let title = if link.title.is_empty() { display_name(&link.target) } else { link.title };
        Self {
            title,
            target: link.target,
            arguments: link.arguments,
            working_directory: link.working_directory,
            icon: link.icon,
            separator: link.separator,
        }
    }
}

/// `%APPDATA%\Microsoft\Windows\Recent`, where jump lists are kept.
fn recent_folder() -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|appdata| PathBuf::from(appdata).join(r"Microsoft\Windows\Recent"))
}

fn known_folders() -> &'static [(String, String)] {
    static FOLDERS: OnceLock<Vec<(String, String)>> = OnceLock::new();
    FOLDERS.get_or_init(platform::known_folder_roots)
}

/// What identifies an app to Windows: one of its windows (when it runs)
/// and its executable.
pub struct AppIdentity<'a> {
    pub window: Option<isize>,
    pub executable: Option<&'a str>,
}

/// Reads an app's jump list, or nothing when it has none (most do).
pub fn load(identity: &AppIdentity) -> Vec<JumpCategory> {
    let Some(recent) = recent_folder() else {
        return Vec::new();
    };
    let window_id = identity.window.and_then(platform::window_app_id);
    let package_id =
        identity.window.and_then(|window| platform::process_package_app_id(platform::window_process(window)));
    let candidates =
        app_id_candidates(window_id.as_deref(), package_id.as_deref(), identity.executable, known_folders());

    for candidate in candidates {
        let hash = app_id_hash(&candidate);
        let automatic = recent.join("AutomaticDestinations").join(format!("{hash}.automaticDestinations-ms"));
        let custom = recent.join("CustomDestinations").join(format!("{hash}.customDestinations-ms"));
        if !automatic.exists() && !custom.exists() {
            continue;
        }
        let dest_list = if automatic.exists() {
            platform::read_dest_list(&automatic).map(|bytes| parse_dest_list(&bytes)).unwrap_or_else(|error| {
                log::debug!("{error}");
                Vec::new()
            })
        } else {
            Vec::new()
        };
        let raw = if custom.exists() {
            platform::read_custom_destinations(&custom).unwrap_or_else(|error| {
                log::debug!("{error}");
                Vec::new()
            })
        } else {
            Vec::new()
        };
        // Without a list of its own, an app shows its recent items; with
        // one, only where it placed the known category.
        let shows_recent = !custom.exists() || raw.iter().any(|category| matches!(category, RawJumpCategory::Known(_)));
        let categories = raw.into_iter().map(|category| match category {
            RawJumpCategory::Custom { name, links } => JumpCategory {
                kind: JumpCategoryKind::Custom,
                name: Some(name),
                items: links.into_iter().map(JumpItem::from).collect(),
            },
            RawJumpCategory::Known(1) => {
                JumpCategory { kind: JumpCategoryKind::Frequent, name: None, items: Vec::new() }
            }
            RawJumpCategory::Known(_) => JumpCategory { kind: JumpCategoryKind::Recent, name: None, items: Vec::new() },
            RawJumpCategory::Tasks(links) => JumpCategory {
                kind: JumpCategoryKind::Tasks,
                name: None,
                items: links.into_iter().map(JumpItem::from).collect(),
            },
        });
        log::debug!("Jump list of {candidate} read from {hash}");
        return assemble(&dest_list, categories.collect(), shows_recent);
    }
    Vec::new()
}

/// Runs a jump list item.
pub fn launch(item: &JumpItem) {
    if item.separator || item.target.is_empty() {
        return;
    }
    if let Err(error) = platform::launch_shell_target(&item.target, &item.arguments, &item.working_directory) {
        log::warn!("{error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checksums_match_real_jump_list_files() {
        // File names seen on Windows 11 for these ids.
        assert_eq!(app_id_hash("Vivaldi.7ZMTWWYOV6YE7ADT3SQKZXNYII"), "f95338cf854b5bcf");
        assert_eq!(app_id_hash("Claude_pzs8sxrjxfjjc!Claude"), "5b74df9d69366704");
    }

    #[test]
    fn candidates_include_known_folder_forms() {
        let folders = [("{6D809377-6AF0-444B-8957-A3773F02200E}".to_string(), r"C:\Program Files".to_string())];
        let candidates = app_id_candidates(None, None, Some(r"C:\Program Files\App\app.exe"), &folders);
        assert_eq!(
            candidates,
            [r"C:\Program Files\App\app.exe", r"{6D809377-6AF0-444B-8957-A3773F02200E}\App\app.exe"]
        );
        let explicit = app_id_candidates(Some("Vendor.App"), None, None, &folders);
        assert_eq!(explicit, ["Vendor.App"]);
    }

    fn entry_bytes(path: &str, pin: u32) -> Vec<u8> {
        let mut bytes = vec![0u8; ENTRY_HEADER];
        bytes[PIN_OFFSET..PIN_OFFSET + 4].copy_from_slice(&pin.to_le_bytes());
        let units: Vec<u16> = path.encode_utf16().collect();
        bytes[PATH_LENGTH_OFFSET..PATH_LENGTH_OFFSET + 2].copy_from_slice(&(units.len() as u16).to_le_bytes());
        bytes.extend(units.iter().flat_map(|unit| unit.to_le_bytes()));
        bytes.extend([0u8; ENTRY_TRAILER]);
        bytes
    }

    #[test]
    fn dest_lists_give_paths_and_pins() {
        let mut bytes = vec![0u8; HEADER];
        bytes[0..4].copy_from_slice(&6u32.to_le_bytes());
        bytes[4..8].copy_from_slice(&2u32.to_le_bytes());
        bytes.extend(entry_bytes(r"C:\Docs\Plan.pdf", u32::MAX));
        bytes.extend(entry_bytes("https://example.com/", 0));
        let entries = parse_dest_list(&bytes);
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0], DestListEntry { path: r"C:\Docs\Plan.pdf".to_string(), pinned_at: None });
        assert_eq!(entries[1].pinned_at, Some(0));
    }

    #[test]
    fn truncated_dest_lists_stop_cleanly() {
        let mut bytes = vec![0u8; HEADER];
        bytes[0..4].copy_from_slice(&6u32.to_le_bytes());
        bytes[4..8].copy_from_slice(&3u32.to_le_bytes());
        bytes.extend(entry_bytes("a.txt", u32::MAX));
        bytes.extend(&entry_bytes("b.txt", u32::MAX)[..20]);
        assert_eq!(parse_dest_list(&bytes).len(), 1);
    }

    #[test]
    fn menus_put_pinned_first_and_tasks_last() {
        let dest = [
            DestListEntry { path: r"C:\a.txt".to_string(), pinned_at: None },
            DestListEntry { path: r"C:\b.txt".to_string(), pinned_at: Some(0) },
        ];
        let task = JumpItem {
            title: "New window".to_string(),
            target: "app.exe".to_string(),
            arguments: String::new(),
            working_directory: String::new(),
            icon: None,
            separator: false,
        };
        let custom = vec![JumpCategory { kind: JumpCategoryKind::Tasks, name: None, items: vec![task] }];
        let kinds: Vec<_> = assemble(&dest, custom, true).into_iter().map(|category| category.kind).collect();
        assert_eq!(kinds, [JumpCategoryKind::Pinned, JumpCategoryKind::Recent, JumpCategoryKind::Tasks]);
    }

    #[test]
    fn names_read_like_the_taskbar() {
        assert_eq!(display_name(r"C:\Docs\Plan.pdf"), "Plan.pdf");
        assert_eq!(display_name(r"D:\Projects\"), "Projects");
        assert_eq!(display_name("https://example.com/page/"), "example.com/page");
    }
}
