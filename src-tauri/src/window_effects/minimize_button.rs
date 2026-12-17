//! Is this press on a window's Minimise button? Pure, unit tested.
//!
//! A wrong "yes" costs nothing (the effect gets ready and is put away), a
//! wrong "no" leaves that window to Windows' own animation.

use super::mesh::Point;
use super::Frame;

/// What a window says is under the pointer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HitArea {
    MinimizeButton,
    /// Maximise, close, an edge: anything that is known not to minimise.
    Other,
    /// The title bar or the content: windows that draw their own buttons
    /// often say no more than that.
    Unknown,
}

/// Where windows that draw their own buttons put Minimise (the third one
/// from the right), logical px from the window's right edge and top.
const OWN_BUTTON_FROM: f32 = 150.0;
const OWN_BUTTON_TO: f32 = 50.0;
const OWN_BUTTON_DEPTH: f32 = 48.0;
/// No title bar is taller: a press lower down is not asked about (asking a
/// window takes a message to its app, and the mouse hook sees every press).
const CAPTION_DEPTH_AT_MOST: f32 = 96.0;

/// Cheap, before asking the window: is this press high enough to be on a button?
pub fn may_be_pressed((_, y): Point, window: Frame, scale: f32) -> bool {
    (0.0..=CAPTION_DEPTH_AT_MOST).contains(&((y - window.top) / scale))
}

pub fn is_pressed(area: HitArea, (x, y): Point, window: Frame, scale: f32) -> bool {
    match area {
        HitArea::MinimizeButton => true,
        HitArea::Other => false,
        HitArea::Unknown => {
            let from_right = (window.left + window.width - x) / scale;
            let depth = (y - window.top) / scale;
            (OWN_BUTTON_TO..=OWN_BUTTON_FROM).contains(&from_right) && (0.0..=OWN_BUTTON_DEPTH).contains(&depth)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const WINDOW: Frame = Frame { left: 100.0, top: 100.0, width: 1000.0, height: 600.0 };

    #[test]
    fn the_window_knows_its_own_buttons_best() {
        assert!(is_pressed(HitArea::MinimizeButton, (0.0, 0.0), WINDOW, 1.0));
        assert!(!is_pressed(HitArea::Other, (980.0, 110.0), WINDOW, 1.0));
    }

    #[test]
    fn a_button_the_app_draws_is_found_by_its_place() {
        let pressed = |x, y, scale| is_pressed(HitArea::Unknown, (x, y), WINDOW, scale);
        assert!(pressed(985.0, 115.0, 1.0));
        assert!(!pressed(1080.0, 115.0, 1.0), "close");
        assert!(!pressed(500.0, 115.0, 1.0), "the middle of the title bar");
        assert!(!pressed(985.0, 300.0, 1.0), "the content");
        assert!(pressed(880.0, 170.0, 1.5), "the same place, on a scaled screen");
    }

    #[test]
    fn only_presses_near_the_top_are_asked_about() {
        assert!(may_be_pressed((500.0, 110.0), WINDOW, 1.0));
        assert!(may_be_pressed((500.0, 230.0), WINDOW, 1.5));
        assert!(!may_be_pressed((500.0, 300.0), WINDOW, 1.0), "the content");
        assert!(
            !may_be_pressed((500.0, 90.0), WINDOW, 1.0),
            "above the window"
        );
    }
}
