//! The dock's entries: pinned apps first, in the user's order, then the other
//! apps with open windows (one entry per app), in a stable order.
//! Pure logic: the window list comes from the platform layer.

use serde::Serialize;

use crate::platform::AppWindow;
use crate::settings::PinnedApp;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DockWindow {
    pub handle: isize,
    pub title: String,
    pub minimized: bool,
}

/// One app in the dock, with its open windows (topmost first).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DockApp {
    /// The executable path in lowercase, or `window:<handle>` when unknown.
    pub id: String,
    /// What the icon is resolved from.
    pub executable: Option<String>,
    /// The app's name for the tooltip: its executable's, else its window's title.
    pub name: String,
    pub windows: Vec<DockWindow>,
    /// One of its windows is the one the user works in.
    pub active: bool,
    /// Kept in the dock when it has no window.
    pub pinned: bool,
}

/// The id an executable gets in the dock (paths compare case-insensitively).
pub fn executable_id(path: &str) -> String {
    path.to_lowercase()
}

/// What a window's app launches and draws its icon from: a hosted Store
/// app's own entry in the Apps folder, else the executable.
fn app_target(window: &AppWindow) -> Option<String> {
    match &window.hosted_app_id {
        Some(app_id) => Some(format!("shell:AppsFolder\\{app_id}")),
        None => window.executable.clone(),
    }
}

fn app_id(window: &AppWindow) -> String {
    match app_target(window) {
        Some(target) => executable_id(&target),
        None => format!("window:{}", window.handle),
    }
}

/// "C:\\…\\code.exe" → "Code".
pub fn executable_name(path: &str) -> Option<String> {
    let file = path.rsplit(['\\', '/']).next()?;
    let stem = file.strip_suffix(".exe").or_else(|| file.strip_suffix(".EXE")).unwrap_or(file);
    let mut letters = stem.chars();
    let first = letters.next()?;
    Some(first.to_uppercase().chain(letters).collect())
}

/// Groups windows by app. Apps keep the order they had (`previous_order`, a
/// list of ids): a new app goes to the end, like on a taskbar, instead of
/// jumping around with the window stacking order.
pub fn group_windows(windows: &[AppWindow], active_window: isize, previous_order: &[String]) -> Vec<DockApp> {
    let mut apps: Vec<DockApp> = Vec::new();
    for window in windows {
        let id = app_id(window);
        let entry = DockWindow { handle: window.handle, title: window.title.clone(), minimized: window.minimized };
        // A minimised window is not the one the user works in, even if it was.
        let active = window.handle == active_window && !window.minimized;
        if let Some(app) = apps.iter_mut().find(|app| app.id == id) {
            app.windows.push(entry);
            app.active |= active;
            continue;
        }
        // A hosted Store app's window title is its name ("Settings").
        let name = match window.hosted_app_id {
            Some(_) => window.title.clone(),
            None => window.executable.as_deref().and_then(executable_name).unwrap_or_else(|| window.title.clone()),
        };
        apps.push(DockApp {
            id,
            executable: app_target(window),
            name,
            windows: vec![entry],
            active,
            pinned: false,
        });
    }
    let rank = |app: &DockApp| previous_order.iter().position(|id| *id == app.id).unwrap_or(usize::MAX);
    // Stable sort: apps new to the dock keep their relative order, at the end.
    apps.sort_by_key(rank);
    apps
}

/// Pinned apps first (with their windows when they run), then the others.
/// `running` comes from `group_windows`.
pub fn dock_entries(pinned: &[PinnedApp], mut running: Vec<DockApp>) -> Vec<DockApp> {
    let mut entries = Vec::with_capacity(pinned.len() + running.len());
    for app in pinned {
        let id = executable_id(&app.path);
        let entry = match running.iter().position(|entry| entry.id == id) {
            Some(index) => DockApp { name: app.name.clone(), pinned: true, ..running.remove(index) },
            None => DockApp {
                id,
                executable: Some(app.path.clone()),
                name: app.name.clone(),
                windows: Vec::new(),
                active: false,
                pinned: true,
            },
        };
        entries.push(entry);
    }
    entries.extend(running);
    entries
}

/// Moves an app to `to`, a position in the dock's whole row (pinned apps
/// first). A pinned app stays among the pinned ones. An app that was not
/// pinned becomes pinned when it is dropped among them, at that spot, and
/// stays as it was when it is dropped among the others. Returns whether the
/// pins changed.
pub fn move_pin(pinned: &mut Vec<PinnedApp>, id: &str, to: usize, newcomer: Option<PinnedApp>) -> bool {
    match pinned.iter().position(|pin| executable_id(&pin.path) == id) {
        Some(from) => {
            let to = to.min(pinned.len() - 1);
            if to == from {
                return false;
            }
            let pin = pinned.remove(from);
            pinned.insert(to, pin);
            true
        }
        None => match newcomer {
            Some(pin) if to < pinned.len() => {
                pinned.insert(to, pin);
                true
            }
            _ => false,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pin(path: &str) -> PinnedApp {
        PinnedApp { path: path.to_string(), name: path.to_string() }
    }

    #[test]
    fn a_pinned_app_moves_among_the_pinned_ones() {
        let mut pins = vec![pin("a"), pin("b"), pin("c")];
        assert!(move_pin(&mut pins, "a", 2, None));
        assert_eq!(pins.iter().map(|pin| pin.path.as_str()).collect::<Vec<_>>(), ["b", "c", "a"]);
        assert!(move_pin(&mut pins, "a", 0, None));
        assert_eq!(pins[0].path, "a");
    }

    #[test]
    fn a_pinned_app_dropped_past_the_pinned_ones_goes_last_among_them() {
        let mut pins = vec![pin("a"), pin("b"), pin("c")];
        assert!(move_pin(&mut pins, "a", 9, None));
        assert_eq!(pins.iter().map(|pin| pin.path.as_str()).collect::<Vec<_>>(), ["b", "c", "a"]);
    }

    #[test]
    fn dropping_a_pinned_app_where_it_is_changes_nothing() {
        let mut pins = vec![pin("a"), pin("b")];
        assert!(!move_pin(&mut pins, "b", 1, None));
        assert!(!move_pin(&mut pins, "b", 5, None));
    }

    #[test]
    fn an_unpinned_app_dropped_among_the_pinned_ones_is_pinned_there() {
        let mut pins = vec![pin("a"), pin("b")];
        assert!(move_pin(&mut pins, "x", 1, Some(pin("x"))));
        assert_eq!(pins.iter().map(|pin| pin.path.as_str()).collect::<Vec<_>>(), ["a", "x", "b"]);
    }

    #[test]
    fn an_unpinned_app_dropped_among_the_others_stays_unpinned() {
        let mut pins = vec![pin("a"), pin("b")];
        assert!(!move_pin(&mut pins, "x", 2, Some(pin("x"))));
        assert!(!move_pin(&mut pins, "x", 0, None));
        assert_eq!(pins.len(), 2);
    }

    fn window(handle: isize, executable: Option<&str>, title: &str) -> AppWindow {
        AppWindow {
            handle,
            title: title.to_string(),
            executable: executable.map(str::to_string),
            hosted_app_id: None,
            minimized: false,
        }
    }

    #[test]
    fn a_hosted_store_app_is_itself_not_its_host() {
        let host = r"C:\Windows\System32\ApplicationFrameHost.exe";
        let hosted = |handle, title, app_id: &str| AppWindow {
            hosted_app_id: Some(app_id.to_string()),
            ..window(handle, Some(host), title)
        };
        let settings = hosted(1, "Settings", "windows.immersivecontrolpanel_cw5n1h2txyewy!microsoft.windows.settings");
        let calculator = hosted(2, "Calculator", "Microsoft.WindowsCalculator_8wekyb3d8bbwe!App");
        let apps = group_windows(&[settings, calculator], 0, &[]);
        assert_eq!(apps.len(), 2, "two Store apps, two entries, though one host");
        assert_eq!(apps[0].name, "Settings");
        assert_eq!(
            apps[1].executable.as_deref(),
            Some(r"shell:AppsFolder\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App")
        );
    }

    #[test]
    fn windows_of_one_app_share_an_entry() {
        let windows = [
            window(1, Some(r"C:\Apps\Code.exe"), "main.rs"),
            window(2, Some(r"C:\Apps\Firefox.exe"), "Docs"),
            window(3, Some(r"C:\apps\code.exe"), "lib.rs"),
        ];
        let apps = group_windows(&windows, 3, &[]);
        assert_eq!(apps.len(), 2);
        assert_eq!(apps[0].name, "Code");
        assert_eq!(apps[0].windows.len(), 2);
        assert!(apps[0].active, "the active window makes its app active");
        assert!(!apps[1].active);
    }

    #[test]
    fn a_minimised_window_does_not_make_its_app_active() {
        let mut minimised = window(1, Some(r"C:\Apps\Code.exe"), "main.rs");
        minimised.minimized = true;
        let apps = group_windows(&[minimised], 1, &[]);
        assert!(!apps[0].active);
    }

    #[test]
    fn known_apps_keep_their_place_and_new_ones_go_last() {
        let windows = [
            window(1, Some(r"C:\Apps\New.exe"), "New"),
            window(2, Some(r"C:\Apps\B.exe"), "B"),
            window(3, Some(r"C:\Apps\A.exe"), "A"),
        ];
        let order = [r"c:\apps\a.exe".to_string(), r"c:\apps\b.exe".to_string()];
        let names: Vec<_> = group_windows(&windows, 0, &order).into_iter().map(|app| app.name).collect();
        assert_eq!(names, ["A", "B", "New"]);
    }

    #[test]
    fn pinned_apps_come_first_running_or_not() {
        let windows =
            [window(1, Some(r"C:\Apps\Firefox.exe"), "Docs"), window(2, Some(r"C:\Apps\Code.exe"), "main.rs")];
        let pinned = [
            PinnedApp { path: r"C:\Apps\code.exe".to_string(), name: "Code".to_string() },
            PinnedApp { path: r"C:\Apps\Mail.exe".to_string(), name: "Mail".to_string() },
        ];
        let entries = dock_entries(&pinned, group_windows(&windows, 0, &[]));
        let names: Vec<_> = entries.iter().map(|entry| entry.name.as_str()).collect();
        assert_eq!(names, ["Code", "Mail", "Firefox"]);
        assert!(entries[0].pinned && entries[0].windows.len() == 1, "a running pinned app keeps its windows");
        assert!(entries[1].pinned && entries[1].windows.is_empty(), "a pinned app stays without windows");
        assert!(!entries[2].pinned);
    }

    #[test]
    fn executable_names_read_like_names() {
        assert_eq!(executable_name(r"C:\Apps\claude.exe").as_deref(), Some("Claude"));
        assert_eq!(executable_name("vivaldi").as_deref(), Some("Vivaldi"));
    }

    #[test]
    fn windows_without_executable_stand_alone() {
        let windows = [window(7, None, "Admin console"), window(8, None, "Other")];
        let apps = group_windows(&windows, 0, &[]);
        assert_eq!(apps.len(), 2);
        assert_eq!(apps[0].id, "window:7");
        assert_eq!(apps[0].name, "Admin console");
    }
}
