//! The dock's entries: pinned apps first, in the user's order, then the other
//! apps with open windows (one entry per app), in a stable order.
//! Pure logic: the window list comes from the platform layer.

use std::collections::HashMap;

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
    /// The group it belongs to (see `PinnedApp::group`); only pinned apps have one.
    pub group: Option<String>,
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
            group: None,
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
            Some(index) => {
                DockApp { name: app.name.clone(), pinned: true, group: app.group.clone(), ..running.remove(index) }
            }
            None => DockApp {
                id,
                executable: Some(app.path.clone()),
                name: app.name.clone(),
                windows: Vec::new(),
                active: false,
                pinned: true,
                group: app.group.clone(),
            },
        };
        entries.push(entry);
    }
    entries.extend(running);
    entries
}

/// How the row names a group, next to the app ids: `group:<id>`.
pub const GROUP_KEY_PREFIX: &str = "group:";

/// The pins once the user has put the row in a new order. `keys` are the
/// row's items (an app's id, or `group:<id>` for a whole group, whose apps
/// stay together and in their order), `pinned_count` how many of the first
/// ones are pinned: an app that was not pinned and now stands among them is
/// pinned, from `newcomers`. Pins the order does not mention are kept after.
pub fn apply_order(
    pinned: &[PinnedApp],
    keys: &[String],
    pinned_count: usize,
    newcomers: &HashMap<String, PinnedApp>,
) -> Vec<PinnedApp> {
    let mut next: Vec<PinnedApp> = Vec::with_capacity(pinned.len() + 1);
    for key in keys.iter().take(pinned_count) {
        if let Some(group) = key.strip_prefix(GROUP_KEY_PREFIX) {
            next.extend(pinned.iter().filter(|pin| pin.group.as_deref() == Some(group)).cloned());
        } else if let Some(pin) = pinned.iter().find(|pin| executable_id(&pin.path) == *key) {
            next.push(pin.clone());
        } else if let Some(pin) = newcomers.get(key) {
            next.push(pin.clone());
        }
    }
    for pin in pinned {
        if !next.iter().any(|kept| kept.path == pin.path) {
            next.push(pin.clone());
        }
    }
    next
}

/// A fresh group id: the time, in hexadecimal.
pub(super) fn new_group_id() -> String {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_nanos());
    format!("g{nanos:x}")
}

/// The index of the pin of app `id`, pinning it (from `newcomers`) when it was not.
fn ensure_pin(pinned: &mut Vec<PinnedApp>, id: &str, newcomers: &HashMap<String, PinnedApp>) -> Option<usize> {
    if let Some(index) = pinned.iter().position(|pin| executable_id(&pin.path) == id) {
        return Some(index);
    }
    pinned.push(newcomers.get(id)?.clone());
    Some(pinned.len() - 1)
}

/// Puts the app `source` in the group of `target` (an app, which then forms
/// a group with it, or `group:<id>`). The apps are pinned if they were not,
/// and the group's apps stay side by side. A group holds at most `most`
/// apps. Returns whether the pins changed.
pub fn group_pins(
    pinned: &mut Vec<PinnedApp>,
    source: &str,
    target: &str,
    newcomers: &HashMap<String, PinnedApp>,
    most: usize,
) -> bool {
    if source == target || source.starts_with(GROUP_KEY_PREFIX) {
        return false;
    }
    // A full group takes no one more.
    let target_group = match target.strip_prefix(GROUP_KEY_PREFIX) {
        Some(group) => Some(group.to_string()),
        None => pinned.iter().find(|pin| executable_id(&pin.path) == target).and_then(|pin| pin.group.clone()),
    };
    if let Some(group) = target_group {
        let size = pinned.iter().filter(|pin| pin.group.as_deref() == Some(group.as_str())).count();
        let already_in = pinned.iter().any(|pin| executable_id(&pin.path) == source && pin.group.as_deref() == Some(group.as_str()));
        if size >= most && !already_in {
            return false;
        }
    }
    let Some(source_index) = ensure_pin(pinned, source, newcomers) else {
        return false;
    };
    let group = match target.strip_prefix(GROUP_KEY_PREFIX) {
        Some(group) if pinned.iter().any(|pin| pin.group.as_deref() == Some(group)) => group.to_string(),
        Some(_) => return false,
        None => {
            let Some(target_index) = ensure_pin(pinned, target, newcomers) else {
                return false;
            };
            let group = pinned[target_index].group.clone().unwrap_or_else(new_group_id);
            pinned[target_index].group = Some(group.clone());
            group
        }
    };
    pinned[source_index].group = Some(group.clone());
    let moved = pinned.remove(source_index);
    // The target (or the group) is still there: the app goes right after its last member.
    let after = pinned.iter().rposition(|pin| pin.group.as_deref() == Some(group.as_str())).map_or(pinned.len(), |at| at + 1);
    pinned.insert(after, moved);
    true
}

/// Breaks a group up: its apps stay pinned, on their own.
pub fn ungroup(pinned: &mut [PinnedApp], group: &str) -> bool {
    let mut changed = false;
    for pin in pinned.iter_mut().filter(|pin| pin.group.as_deref() == Some(group)) {
        pin.group = None;
        changed = true;
    }
    changed
}

/// Takes the app `id` out of its group (the group goes if it was the second to last).
pub fn leave_group(pinned: &mut [PinnedApp], id: &str) -> bool {
    let Some(group) = pinned.iter().find(|pin| executable_id(&pin.path) == id).and_then(|pin| pin.group.clone()) else {
        return false;
    };
    if pinned.iter().filter(|pin| pin.group.as_deref() == Some(group.as_str())).count() <= 2 {
        return ungroup(pinned, &group);
    }
    for pin in pinned.iter_mut().filter(|pin| executable_id(&pin.path) == id) {
        pin.group = None;
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pin(path: &str) -> PinnedApp {
        PinnedApp::new(path, path)
    }

    fn paths(pins: &[PinnedApp]) -> Vec<&str> {
        pins.iter().map(|pin| pin.path.as_str()).collect()
    }

    fn newcomers(ids: &[&str]) -> HashMap<String, PinnedApp> {
        ids.iter().map(|id| ((*id).to_string(), pin(id))).collect()
    }

    fn keys(items: &[&str]) -> Vec<String> {
        items.iter().map(|item| (*item).to_string()).collect()
    }

    #[test]
    fn a_new_order_reorders_the_pins() {
        let pins = vec![pin("a"), pin("b"), pin("c")];
        let next = apply_order(&pins, &keys(&["b", "c", "a", "x"]), 3, &newcomers(&[]));
        assert_eq!(paths(&next), ["b", "c", "a"]);
    }

    #[test]
    fn an_app_dropped_among_the_pinned_ones_is_pinned_there() {
        let pins = vec![pin("a"), pin("b")];
        let next = apply_order(&pins, &keys(&["a", "x", "b", "y"]), 3, &newcomers(&["x"]));
        assert_eq!(paths(&next), ["a", "x", "b"]);
    }

    #[test]
    fn a_group_moves_as_one_block_in_its_own_order() {
        let mut grouped_a = pin("a");
        grouped_a.group = Some("g1".to_string());
        let mut grouped_b = pin("b");
        grouped_b.group = Some("g1".to_string());
        let pins = vec![grouped_a, grouped_b, pin("c")];
        let next = apply_order(&pins, &keys(&["c", "group:g1"]), 2, &newcomers(&[]));
        assert_eq!(paths(&next), ["c", "a", "b"]);
    }

    #[test]
    fn pins_the_order_forgot_are_kept() {
        let pins = vec![pin("a"), pin("b"), pin("c")];
        let next = apply_order(&pins, &keys(&["c"]), 1, &newcomers(&[]));
        assert_eq!(paths(&next), ["c", "a", "b"]);
    }

    #[test]
    fn dropping_an_app_on_another_makes_a_group_with_them_side_by_side() {
        let mut pins = vec![pin("a"), pin("b"), pin("c")];
        assert!(group_pins(&mut pins, "a", "c", &newcomers(&[]), 5));
        assert_eq!(paths(&pins), ["b", "c", "a"]);
        assert!(pins[1].group.is_some() && pins[1].group == pins[2].group);
        assert!(pins[0].group.is_none());
    }

    #[test]
    fn a_running_app_that_was_not_pinned_is_pinned_when_grouped() {
        let mut pins = vec![pin("a")];
        assert!(group_pins(&mut pins, "x", "a", &newcomers(&["x"]), 5));
        assert_eq!(paths(&pins), ["a", "x"]);
        assert_eq!(pins[0].group, pins[1].group);
    }

    #[test]
    fn dropping_an_app_on_a_group_joins_it() {
        let mut pins = vec![pin("a"), pin("b"), pin("c")];
        group_pins(&mut pins, "a", "b", &newcomers(&[]), 5);
        let group = pins.iter().find_map(|pin| pin.group.clone()).expect("a group");
        assert!(group_pins(&mut pins, "c", &format!("group:{group}"), &newcomers(&[]), 5));
        assert!(pins.iter().all(|pin| pin.group.as_deref() == Some(group.as_str())));
        assert_eq!(pins.len(), 3);
    }

    #[test]
    fn grouping_refuses_an_app_with_itself_a_group_as_source_and_unknown_apps() {
        let mut pins = vec![pin("a"), pin("b")];
        assert!(!group_pins(&mut pins, "a", "a", &newcomers(&[]), 5));
        assert!(!group_pins(&mut pins, "group:g", "a", &newcomers(&[]), 5));
        assert!(!group_pins(&mut pins, "zzz", "a", &newcomers(&[]), 5));
        assert!(!group_pins(&mut pins, "a", "group:nope", &newcomers(&[]), 5));
        assert!(pins.iter().all(|pin| pin.group.is_none()));
    }

    #[test]
    fn a_full_group_takes_no_one_more() {
        let mut pins = vec![pin("a"), pin("b"), pin("c")];
        assert!(group_pins(&mut pins, "a", "b", &newcomers(&[]), 2));
        let group = pins.iter().find_map(|pin| pin.group.clone()).expect("a group");
        assert!(!group_pins(&mut pins, "c", &format!("group:{group}"), &newcomers(&[]), 2));
        assert!(!group_pins(&mut pins, "c", "a", &newcomers(&[]), 2), "dropped on one of its apps either");
        assert!(pins.iter().find(|pin| pin.path == "c").is_some_and(|pin| pin.group.is_none()));
    }

    #[test]
    fn leaving_a_group_of_two_breaks_it_and_of_three_keeps_the_others() {
        let mut pins = vec![pin("a"), pin("b"), pin("c")];
        group_pins(&mut pins, "a", "b", &newcomers(&[]), 5);
        group_pins(&mut pins, "c", "b", &newcomers(&[]), 5);
        assert!(leave_group(&mut pins, "c"));
        assert_eq!(pins.iter().filter(|pin| pin.group.is_some()).count(), 2);
        assert!(leave_group(&mut pins, "a"));
        assert!(pins.iter().all(|pin| pin.group.is_none()), "two apps are no longer a group once one leaves");
    }

    #[test]
    fn ungrouping_frees_every_app_of_the_group() {
        let mut pins = vec![pin("a"), pin("b")];
        group_pins(&mut pins, "a", "b", &newcomers(&[]), 5);
        let group = pins[0].group.clone().expect("a group");
        assert!(ungroup(&mut pins, &group));
        assert!(pins.iter().all(|pin| pin.group.is_none()));
        assert!(!ungroup(&mut pins, &group));
    }

    #[test]
    fn pinned_entries_carry_their_group() {
        let mut grouped = pin("c:\\a.exe");
        grouped.group = Some("g1".to_string());
        let entries = dock_entries(&[grouped], Vec::new());
        assert_eq!(entries[0].group.as_deref(), Some("g1"));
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
            PinnedApp::new(r"C:\Apps\code.exe", "Code"),
            PinnedApp::new(r"C:\Apps\Mail.exe", "Mail"),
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
