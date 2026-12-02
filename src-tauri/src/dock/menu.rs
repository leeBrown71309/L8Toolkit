//! What an app's right-click menu offers besides its jump list: launch,
//! pin, find, close. The menu itself is drawn by the popover page.

use serde::{Deserialize, Serialize};

use super::apps::DockApp;
use crate::settings::Gap;

/// What a menu entry does to the app it was opened on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MenuAction {
    /// Launches the app.
    Open,
    /// Launches it again while it runs.
    NewWindow,
    Pin,
    Unpin,
    /// Takes the app out of its group.
    RemoveFromGroup,
    /// A thin line, or some room, right after the app in the dock.
    AddSeparator,
    AddSpace,
    RemoveGap,
    Reveal,
    /// Closes its windows (the count tells the label).
    Close,
    /// The dock's own menu (a click beside the apps).
    Settings,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuEntry {
    pub action: MenuAction,
    /// Windows a Close entry closes.
    pub count: usize,
}

fn entry(action: MenuAction) -> MenuEntry {
    MenuEntry { action, count: 0 }
}

/// The entries of an app's menu, like a taskbar button's.
pub fn app_entries(app: &DockApp) -> Vec<MenuEntry> {
    let mut entries = Vec::new();
    if app.executable.is_some() {
        entries.push(entry(if app.windows.is_empty() { MenuAction::Open } else { MenuAction::NewWindow }));
        entries.push(entry(if app.pinned { MenuAction::Unpin } else { MenuAction::Pin }));
        if app.group.is_some() {
            entries.push(entry(MenuAction::RemoveFromGroup));
        } else if app.pinned {
            // A group's own menu places its gap; a lone pinned app has it here.
            match app.gap {
                None => entries.extend([entry(MenuAction::AddSeparator), entry(MenuAction::AddSpace)]),
                Some(Gap::Line | Gap::Space) => entries.push(entry(MenuAction::RemoveGap)),
            }
        }
        entries.push(entry(MenuAction::Reveal));
    }
    if !app.windows.is_empty() {
        entries.push(MenuEntry { action: MenuAction::Close, count: app.windows.len() });
    }
    entries
}

/// The dock's own menu.
pub fn dock_entries() -> Vec<MenuEntry> {
    vec![entry(MenuAction::Settings)]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dock::apps::DockWindow;

    fn app(windows: usize, pinned: bool) -> DockApp {
        DockApp {
            id: "c:\\\\app.exe".to_string(),
            executable: Some("C:\\\\app.exe".to_string()),
            name: "App".to_string(),
            windows: (0..windows)
                .map(|handle| DockWindow { handle: handle as isize, title: String::new(), minimized: false })
                .collect(),
            active: false,
            pinned,
            group: None,
            gap: None,
            badge: 0,
            attention: false,
        }
    }

    #[test]
    fn running_apps_offer_a_new_window_and_closing() {
        let actions: Vec<_> =
            app_entries(&app(2, false)).into_iter().map(|entry| (entry.action, entry.count)).collect();
        assert_eq!(
            actions,
            [(MenuAction::NewWindow, 0), (MenuAction::Pin, 0), (MenuAction::Reveal, 0), (MenuAction::Close, 2)]
        );
    }

    #[test]
    fn pinned_apps_without_windows_open_and_unpin() {
        let actions: Vec<_> = app_entries(&app(0, true)).into_iter().map(|entry| entry.action).collect();
        assert_eq!(
            actions,
            [MenuAction::Open, MenuAction::Unpin, MenuAction::AddSeparator, MenuAction::AddSpace, MenuAction::Reveal]
        );
    }

    #[test]
    fn a_pinned_app_with_a_gap_offers_to_take_it_away() {
        let spaced = DockApp { gap: Some(Gap::Space), ..app(0, true) };
        let actions: Vec<_> = app_entries(&spaced).into_iter().map(|entry| entry.action).collect();
        assert_eq!(actions, [MenuAction::Open, MenuAction::Unpin, MenuAction::RemoveGap, MenuAction::Reveal]);
    }

    #[test]
    fn an_app_of_a_group_can_leave_it_from_its_own_menu() {
        let grouped = DockApp { group: Some("g1".to_string()), ..app(0, true) };
        let actions: Vec<_> = app_entries(&grouped).into_iter().map(|entry| entry.action).collect();
        assert_eq!(actions, [MenuAction::Open, MenuAction::Unpin, MenuAction::RemoveFromGroup, MenuAction::Reveal]);
    }
}
