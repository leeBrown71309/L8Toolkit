//! Where the status area's window sits and which part of it is drawn.
//!
//! The window is a fixed transparent canvas in the top-right corner: the page
//! morphs the pill inside it and never resizes the window (that stutters).
//! It reports the rectangles it draws; the pointer counts as "on" the status
//! area only inside them, and goes through the window everywhere else.

use serde::Deserialize;

use crate::platform::ScreenRect;

/// Room for a full page of the pill's items, and for the widest panel and its
/// shadow (logical pixels). More items go to another page of the pill.
pub const WINDOW_WIDTH: f64 = 520.0;
pub const WINDOW_HEIGHT: f64 = 640.0;

/// A rectangle the page draws, in CSS pixels from the window's top left.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DrawnRect {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
}

impl DrawnRect {
    fn is_valid(&self) -> bool {
        [self.left, self.top, self.right, self.bottom].iter().all(|value| value.is_finite())
            && self.right > self.left
            && self.bottom > self.top
    }
}

/// The window on screen, in physical pixels, and the scale of its monitor.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WindowFrame {
    pub left: i32,
    pub top: i32,
    pub width: i32,
    pub height: i32,
    pub scale: f64,
}

impl WindowFrame {
    /// The top-right corner of a monitor (`screen`: its physical rectangle).
    pub fn top_right(screen: ScreenRect, scale: f64) -> Self {
        let width = (WINDOW_WIDTH * scale).round() as i32;
        let height = (WINDOW_HEIGHT * scale).round() as i32;
        Self { left: screen.2 - width, top: screen.1, width, height, scale }
    }

    /// True when the screen point lies on one of the drawn rectangles, grown
    /// by `padding` CSS pixels (a forgiving margin around the idle pill).
    pub fn is_over(&self, rects: &[DrawnRect], padding: f64, x: i32, y: i32) -> bool {
        let local_x = f64::from(x - self.left) / self.scale;
        let local_y = f64::from(y - self.top) / self.scale;
        rects.iter().any(|rect| {
            // The pill touches the top edge: the pointer pushed against the
            // screen's edge (y = 0, maybe above the window) still counts.
            let top = if rect.top <= 0.0 { f64::NEG_INFINITY } else { rect.top - padding };
            local_x >= rect.left - padding
                && local_x < rect.right + padding
                && local_y >= top
                && local_y < rect.bottom + padding
        })
    }

    /// True when the pointer is pushed against the top edge of the screen,
    /// within the horizontal span of the drawn rectangles (where the pill
    /// would be while it is folded away).
    pub fn is_on_top_edge_above(&self, rects: &[DrawnRect], x: i32, y: i32) -> bool {
        if y > self.top {
            return false;
        }
        let local_x = f64::from(x - self.left) / self.scale;
        rects.iter().any(|rect| local_x >= rect.left && local_x < rect.right)
    }

    /// A screen point in the page's CSS pixels.
    pub fn local_point(&self, x: i32, y: i32) -> (f64, f64) {
        (f64::from(x - self.left) / self.scale, f64::from(y - self.top) / self.scale)
    }
}

/// Keeps only well-formed rectangles; anything else is a page bug.
pub fn valid_rects(rects: Vec<DrawnRect>) -> Vec<DrawnRect> {
    let total = rects.len();
    let valid: Vec<DrawnRect> = rects.into_iter().filter(DrawnRect::is_valid).collect();
    if valid.len() != total {
        log::warn!("Ignoring {} invalid status area rectangle(s)", total - valid.len());
    }
    valid
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(left: f64, top: f64, right: f64, bottom: f64) -> DrawnRect {
        DrawnRect { left, top, right, bottom }
    }

    #[test]
    fn window_sits_in_the_top_right_corner() {
        let frame = WindowFrame::top_right((1920, 0, 3840, 1080), 1.5);
        assert_eq!(frame.width, 780);
        assert_eq!(frame.left, 3840 - 780);
        assert_eq!(frame.top, 0);
    }

    #[test]
    fn pointer_is_over_the_drawn_pill_only() {
        let frame = WindowFrame { left: 1000, top: 0, width: 920, height: 1280, scale: 2.0 };
        let pill = [rect(200.0, 0.0, 440.0, 30.0)];
        assert!(frame.is_over(&pill, 0.0, 1000 + 400, 20));
        assert!(!frame.is_over(&pill, 0.0, 1000 + 300, 20), "left of the pill");
        assert!(!frame.is_over(&pill, 0.0, 1000 + 400, 70), "below the pill");
        assert!(frame.is_over(&pill, 6.0, 1000 + 395, 70), "within the margin");
        assert!(frame.is_over(&pill, 0.0, 1000 + 500, -2), "pushed against the top edge");
    }

    #[test]
    fn the_folded_pill_listens_to_the_top_edge_only() {
        let frame = WindowFrame { left: 1000, top: 0, width: 920, height: 1280, scale: 2.0 };
        let pill = [rect(200.0, 0.0, 440.0, 28.0)];
        assert!(frame.is_on_top_edge_above(&pill, 1000 + 500, 0));
        assert!(!frame.is_on_top_edge_above(&pill, 1000 + 500, 1), "one pixel below the edge");
        assert!(!frame.is_on_top_edge_above(&pill, 1000 + 300, 0), "beside the pill");
    }

    #[test]
    fn malformed_rects_are_dropped() {
        let rects =
            valid_rects(vec![rect(0.0, 0.0, 10.0, 10.0), rect(5.0, 0.0, 5.0, 10.0), rect(f64::NAN, 0.0, 1.0, 1.0)]);
        assert_eq!(rects.len(), 1);
    }

    #[test]
    fn local_points_follow_the_scale() {
        let frame = WindowFrame { left: 100, top: 0, width: 920, height: 1280, scale: 2.0 };
        assert_eq!(frame.local_point(140, 60), (20.0, 30.0));
    }
}
