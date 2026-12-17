//! The apps the user worked in last, most recent first, for the Start panel.
//!
//! The launch history (`usage.rs`) only knows what was started from L8's own
//! search: here every app that came to the front counts, however it was
//! opened. The list survives restarts, so it also offers apps closed since.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use super::apps::DockApp;
use crate::json_file;

const FILE_NAME: &str = "recent-apps.json";
/// More than the panel shows: some may be uninstalled since.
const MAX_REMEMBERED: usize = 24;
/// Store apps start through the shell, not from a file.
const SHELL_PREFIX: &str = "shell:";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RememberedApp {
    id: String,
    name: String,
    executable: String,
}

/// An app of the Start panel's recent row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentApp {
    pub id: String,
    pub name: String,
    /// What it starts from, and its icon is read from.
    pub executable: String,
    /// It has a window open: choosing it brings that window forward.
    pub running: bool,
}

pub struct RecentApps {
    path: PathBuf,
    apps: Mutex<Vec<RememberedApp>>,
}

impl RecentApps {
    pub fn load(data_dir: &Path) -> Self {
        let path = data_dir.join(FILE_NAME);
        Self { apps: Mutex::new(json_file::read_or_default(&path)), path }
    }

    fn apps(&self) -> std::sync::MutexGuard<'_, Vec<RememberedApp>> {
        self.apps.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// An app has the focus: it becomes the most recent one. Asked several
    /// times per second, so nothing is written unless the app changed.
    pub fn used(&self, app: &DockApp) {
        let Some(executable) = app.executable.clone() else { return };
        let snapshot = {
            let mut apps = self.apps();
            if apps.first().is_some_and(|first| first.id == app.id) {
                return;
            }
            apps.retain(|known| known.id != app.id);
            apps.insert(0, RememberedApp { id: app.id.clone(), name: app.name.clone(), executable });
            apps.truncate(MAX_REMEMBERED);
            apps.clone()
        };
        if let Err(error) = json_file::write_atomically(&self.path, &snapshot) {
            log::warn!("Cannot save the recent apps: {error}");
        }
    }

    /// The most recent first, then the open apps not used yet since L8 runs.
    /// Apps uninstalled meanwhile are left out.
    pub fn list(&self, open: &[DockApp], limit: usize) -> Vec<RecentApp> {
        let remembered = self.apps().clone();
        list_recent(&remembered, open, limit, |executable| {
            executable.starts_with(SHELL_PREFIX) || Path::new(executable).exists()
        })
    }

    pub fn executable_of(&self, id: &str) -> Option<String> {
        self.apps().iter().find(|app| app.id == id).map(|app| app.executable.clone())
    }
}

fn list_recent(
    remembered: &[RememberedApp],
    open: &[DockApp],
    limit: usize,
    is_installed: impl Fn(&str) -> bool,
) -> Vec<RecentApp> {
    let has_window = |id: &str| open.iter().any(|app| app.id == id && !app.windows.is_empty());
    let used = remembered.iter().filter(|app| is_installed(&app.executable)).map(|app| RecentApp {
        id: app.id.clone(),
        name: app.name.clone(),
        executable: app.executable.clone(),
        running: has_window(&app.id),
    });
    let unused = open
        .iter()
        .filter(|app| !app.windows.is_empty() && !remembered.iter().any(|known| known.id == app.id))
        .filter_map(|app| {
            let executable = app.executable.clone()?;
            Some(RecentApp { id: app.id.clone(), name: app.name.clone(), executable, running: true })
        });
    used.chain(unused).take(limit).collect()
}

#[cfg(test)]
mod tests {
    use super::super::apps::DockWindow;
    use super::*;

    fn dock_app(id: &str, open: bool) -> DockApp {
        let window = DockWindow { handle: 1, title: id.to_string(), minimized: false };
        DockApp {
            id: id.to_string(),
            executable: Some(format!("C:\\{id}.exe")),
            name: id.to_string(),
            windows: if open { vec![window] } else { Vec::new() },
            active: false,
            pinned: false,
            group: None,
            gap: None,
            badge: 0,
            attention: false,
        }
    }

    fn ids(apps: &[RecentApp]) -> Vec<&str> {
        apps.iter().map(|app| app.id.as_str()).collect()
    }

    #[test]
    fn the_last_app_used_comes_first_and_the_list_survives_a_restart() {
        let dir = std::env::temp_dir().join("l8-recent-apps-test");
        let _ = std::fs::remove_dir_all(&dir);
        let recent = RecentApps::load(&dir);
        for id in ["code", "chrome", "code"] {
            recent.used(&dock_app(id, true));
        }
        let remembered = RecentApps::load(&dir).apps().clone();
        assert_eq!(remembered.iter().map(|app| app.id.as_str()).collect::<Vec<_>>(), ["code", "chrome"]);
        assert_eq!(recent.executable_of("chrome").as_deref(), Some("C:\\chrome.exe"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn closed_apps_stay_listed_and_open_ones_complete_the_row() {
        let remembered = ["figma", "gone", "code"].map(|id| RememberedApp {
            id: id.to_string(),
            name: id.to_string(),
            executable: id.to_string(),
        });
        let open = [dock_app("code", true), dock_app("steam", true), dock_app("pinned", false)];
        let list = list_recent(&remembered, &open, 10, |executable| executable != "gone");
        assert_eq!(ids(&list), ["figma", "code", "steam"]);
        assert_eq!(list.iter().map(|app| app.running).collect::<Vec<_>>(), [false, true, true]);
        assert_eq!(list_recent(&remembered, &open, 1, |_| true).len(), 1);
    }
}
