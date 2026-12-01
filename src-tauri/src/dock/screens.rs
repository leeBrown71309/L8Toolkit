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
    fn only_the_primary_dock_exists_unless_every_screen_is_asked_for() {
        assert_eq!(wanted_labels(false, 2), vec!["dock"]);
        assert_eq!(wanted_labels(true, 0), vec!["dock"]);
        assert_eq!(wanted_labels(true, 2), vec!["dock", "dock-screen-1", "dock-screen-2"]);
    }
}
