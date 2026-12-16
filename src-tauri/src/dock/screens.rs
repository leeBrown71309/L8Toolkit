//! Which docks exist, and on which screen each one stands. Pure, unit tested.
//!
//! The primary screen's dock is "dock"; each other screen gets "dock-screen-1",
//! "dock-screen-2"... in the order of the screens from left to right, then top
//! to bottom. A window keeps its label for good, so when screens come and go
//! the docks are matched to screens again by that order.

use crate::platform::ScreenRect;

pub const PRIMARY_LABEL: &str = "dock";
/// Keep in sync with `window-kind.ts` and `capabilities/default.json`.
pub const SECONDARY_LABEL_PREFIX: &str = "dock-screen-";

pub fn is_dock_label(label: &str) -> bool {
    label == PRIMARY_LABEL || secondary_index(label).is_some()
}

/// "dock-screen-2" is the second other screen, index 1.
pub fn secondary_index(label: &str) -> Option<usize> {
    let number: usize = label.strip_prefix(SECONDARY_LABEL_PREFIX)?.parse().ok()?;
    number.checked_sub(1)
}

pub fn secondary_label(index: usize) -> String {
    format!("{SECONDARY_LABEL_PREFIX}{}", index + 1)
}

/// The screens other than the primary one, from left to right, then top to bottom.
pub fn secondary_screens(screens: &[ScreenRect], primary: ScreenRect) -> Vec<ScreenRect> {
    let mut others: Vec<ScreenRect> = screens.iter().copied().filter(|screen| *screen != primary).collect();
    others.sort_by_key(|screen| (screen.0, screen.1));
    others.dedup();
    others
}

/// The docks that should exist: the primary one, and one per other screen
/// when the dock is shown on every screen.
pub fn wanted_labels(all_screens: bool, secondary_count: usize) -> Vec<String> {
    let mut labels = vec![PRIMARY_LABEL.to_string()];
    if all_screens {
        labels.extend((0..secondary_count).map(secondary_label));
    }
    labels
}

/// The dock whose Start panel the Windows key opens: on the screen of the
/// window the user works in, else (the desktop is in front) on the pointer's.
/// A screen without a dock leaves it to the primary one.
pub fn dock_in_use(
    docks: &[(String, ScreenRect)],
    focused: Option<ScreenRect>,
    pointer: Option<(i32, i32)>,
) -> Option<String> {
    let holds = |screen: &ScreenRect, (x, y): (i32, i32)| {
        x >= screen.0 && x < screen.2 && y >= screen.1 && y < screen.3
    };
    let in_use = docks.iter().find(|(_, screen)| match focused {
        Some(focused) => *screen == focused,
        None => pointer.is_some_and(|point| holds(screen, point)),
    });
    in_use
        .or_else(|| docks.iter().find(|(label, _)| label == PRIMARY_LABEL))
        .or_else(|| docks.first())
        .map(|(label, _)| label.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    const PRIMARY: ScreenRect = (0, 0, 2560, 1440);
    const RIGHT: ScreenRect = (2560, 0, 4480, 1080);
    const LEFT: ScreenRect = (-1920, 0, 0, 1080);

    #[test]
    fn labels_tell_the_docks_apart_from_the_popover() {
        assert!(is_dock_label("dock"));
        assert!(is_dock_label("dock-screen-1"));
        assert!(!is_dock_label("dock-popover"));
        assert!(!is_dock_label("dock-screen-"));
        assert!(!is_dock_label("dock-screen-0"));
        assert!(!is_dock_label("notch"));
    }

    #[test]
    fn a_label_names_its_screen_by_order() {
        assert_eq!(secondary_label(0), "dock-screen-1");
        assert_eq!(secondary_index("dock-screen-1"), Some(0));
        assert_eq!(secondary_index("dock-screen-3"), Some(2));
        assert_eq!(secondary_index("dock"), None);
    }

    #[test]
    fn other_screens_are_ordered_left_to_right_without_the_primary() {
        assert_eq!(secondary_screens(&[RIGHT, PRIMARY, LEFT], PRIMARY), vec![LEFT, RIGHT]);
        assert!(secondary_screens(&[PRIMARY], PRIMARY).is_empty());
    }

    #[test]
    fn a_screen_listed_twice_gets_one_dock() {
        assert_eq!(secondary_screens(&[RIGHT, PRIMARY, RIGHT], PRIMARY), vec![RIGHT]);
    }

    #[test]
    fn the_windows_key_opens_start_where_the_user_works() {
        let docks = [("dock".to_string(), PRIMARY), ("dock-screen-1".to_string(), RIGHT)];
        let on_right = Some((3000, 500));
        let in_use = |focused, pointer| dock_in_use(&docks, focused, pointer);
        assert_eq!(in_use(Some(RIGHT), Some((10, 10))).as_deref(), Some("dock-screen-1"));
        assert_eq!(in_use(Some(PRIMARY), on_right).as_deref(), Some("dock"), "the focus wins over the pointer");
        assert_eq!(in_use(None, on_right).as_deref(), Some("dock-screen-1"), "on the desktop, the pointer decides");
        assert_eq!(in_use(Some(LEFT), on_right).as_deref(), Some("dock"), "no dock there: the primary one");
        assert_eq!(in_use(None, None).as_deref(), Some("dock"));
        assert_eq!(dock_in_use(&[], Some(PRIMARY), None), None);
    }

    #[test]
    fn only_the_primary_dock_exists_unless_every_screen_is_asked_for() {
        assert_eq!(wanted_labels(false, 2), vec!["dock"]);
        assert_eq!(wanted_labels(true, 0), vec!["dock"]);
        assert_eq!(wanted_labels(true, 2), vec!["dock", "dock-screen-1", "dock-screen-2"]);
    }
}
