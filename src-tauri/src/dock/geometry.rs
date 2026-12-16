//! Where the dock sits on screen and which pointer positions concern it.
//! Pure arithmetic on physical pixels, unit tested.
//!
//! The dock window is taller and wider than the dock itself: icons grow
//! above the bar on hover, and the shape's shoulders and shadow need room on
//! the sides. That extra room must not swallow clicks meant for the windows
//! under it, so the window only takes the pointer over the bar itself.

use crate::platform::ScreenRect;
use crate::settings::DockIconSize;
use crate::window_effects::genie::Neck;

/// Logical sizes. Keep in sync with `dock-sizes.ts`.
/// The room above the bar where hovered icons grow and rise.
const LIFT_BAND_HEIGHT: f64 = 38.0;

/// The bar resting on the bottom edge (in the fixed mode, the strip windows
/// leave free): the icon size decides how tall it is. Medium is the original.
pub fn bar_height(size: DockIconSize) -> f64 {
    match size {
        DockIconSize::Small => 48.0,
        DockIconSize::Medium => 58.0,
        DockIconSize::Large => 68.0,
    }
}

/// The dock's window: the bar and the band above it.
pub fn window_height(size: DockIconSize) -> f64 {
    bar_height(size) + LIFT_BAND_HEIGHT
}
/// Room on each side of the bar: its concave shoulders (16px) and its shadow.
pub const SIDE_ROOM: f64 = 40.0;
const SHOULDER: f64 = 16.0;
/// The bar's rounded top corners; keep in sync with `--dock-r` in dock.css.
const TOP_CORNER: f64 = 20.0;
/// The pointer is "at the bottom edge" within this many logical pixels of it.
const EDGE_DEPTH: f64 = 2.0;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DockGeometry {
    /// The monitor the dock lives on.
    pub screen: ScreenRect,
    pub window: ScreenRect,
    /// The bar with its shoulders: where the window takes the pointer.
    pub bar: ScreenRect,
    /// Height of the band above the bar where magnified icons are drawn.
    pub lift_band: i32,
    pub edge_depth: i32,
    pub scale: f64,
}

fn scaled(logical: f64, scale: f64) -> i32 {
    (logical * scale).round() as i32
}

impl DockGeometry {
    /// `bottom` is where the bar rests (the screen's bottom, or the top of
    /// another app bar below ours); `bar_width` is in logical pixels.
    pub fn compute(screen: ScreenRect, bottom: i32, bar_width: f64, size: DockIconSize, scale: f64) -> Self {
        let screen_width = screen.2 - screen.0;
        let window_width = scaled(bar_width + SIDE_ROOM * 2.0, scale).min(screen_width);
        let window_height = scaled(window_height(size), scale);
        let left = screen.0 + (screen_width - window_width) / 2;
        let window = (left, bottom - window_height, left + window_width, bottom);

        let center = left + window_width / 2;
        let half_bar = scaled(bar_width / 2.0 + SHOULDER, scale);
        let bar_top = bottom - scaled(bar_height(size), scale);
        let bar = (center - half_bar, bar_top, center + half_bar, bottom);
        Self {
            screen,
            window,
            bar,
            lift_band: window_height - scaled(bar_height(size), scale),
            edge_depth: scaled(EDGE_DEPTH, scale).max(1),
            scale,
        }
    }

    /// The point is on this dock's screen (one dock stands on each screen).
    pub fn holds(&self, x: i32, y: i32) -> bool {
        x >= self.screen.0 && x < self.screen.2 && y >= self.screen.1 && y <= self.screen.3
    }

    /// Over the bar, or over the band above it too when `with_lift` (icons
    /// grown on hover stay reachable once the pointer is on the dock).
    pub fn is_over_dock(&self, x: i32, y: i32, with_lift: bool) -> bool {
        let top = if with_lift { self.bar.1 - self.lift_band } else { self.bar.1 };
        x >= self.bar.0 && x < self.bar.2 && y >= top && y < self.bar.3
    }

    /// The flat part of the bar's top edge (between its rounded corners),
    /// physical px: what stands on the dock must stay within it.
    pub fn flat_top(&self, scale: f64) -> (i32, i32) {
        let inset = scaled(SHOULDER + TOP_CORNER, scale);
        (self.bar.0 + inset, self.bar.2 - inset)
    }

    /// Where a minimised window goes, physical px: the middle of its icon, or
    /// the screen's edge below it while the dock is away. `offset` and
    /// `width` are the icon's, logical, from the middle of the dock.
    pub fn neck(&self, offset: f64, width: f64, revealed: bool) -> Neck {
        let middle = f64::from(self.window.0 + self.window.2) / 2.0;
        let y = if revealed { f64::from(self.bar.1 + self.bar.3) / 2.0 } else { f64::from(self.screen.3) };
        Neck {
            center: (middle + offset * self.scale) as f32,
            half_width: (width * self.scale / 2.0) as f32,
            y: y as f32,
        }
    }

    /// The pointer pushed against the bottom edge of the dock's monitor.
    pub fn is_at_bottom_edge(&self, x: i32, y: i32) -> bool {
        x >= self.screen.0 && x < self.screen.2 && y >= self.screen.3 - self.edge_depth && y < self.screen.3
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: ScreenRect = (0, 0, 2560, 1440);
    const MEDIUM: DockIconSize = DockIconSize::Medium;

    #[test]
    fn the_window_is_centred_on_the_bottom_edge() {
        let geometry = DockGeometry::compute(SCREEN, 1440, 400.0, MEDIUM, 1.0);
        assert_eq!(geometry.window, (1040, 1344, 1520, 1440));
        assert_eq!(geometry.bar, (1064, 1382, 1496, 1440));
    }

    #[test]
    fn the_icon_size_decides_the_bar_and_keeps_the_band_above_it() {
        let height = |size| {
            let geometry = DockGeometry::compute(SCREEN, 1440, 400.0, size, 1.0);
            (geometry.bar.3 - geometry.bar.1, geometry.lift_band, geometry.window.3 - geometry.window.1)
        };
        assert_eq!(height(DockIconSize::Small), (48, 38, 86));
        assert_eq!(height(DockIconSize::Medium), (58, 38, 96), "the original dock");
        assert_eq!(height(DockIconSize::Large), (68, 38, 106));
    }

    #[test]
    fn sizes_follow_the_display_scale() {
        let geometry = DockGeometry::compute(SCREEN, 1440, 400.0, MEDIUM, 2.0);
        assert_eq!(geometry.window.3 - geometry.window.1, 192);
        assert_eq!(geometry.bar.3 - geometry.bar.1, 116);
    }

    #[test]
    fn only_the_bar_takes_the_pointer_until_it_is_hovered() {
        let geometry = DockGeometry::compute(SCREEN, 1440, 400.0, MEDIUM, 1.0);
        assert!(geometry.is_over_dock(1280, 1400, false));
        assert!(!geometry.is_over_dock(1280, 1360, false), "the empty room above the bar");
        assert!(geometry.is_over_dock(1280, 1360, true), "a grown icon, once hovering");
        assert!(!geometry.is_over_dock(1050, 1400, true), "the side room");
    }

    #[test]
    fn a_dock_holds_the_points_of_its_own_screen() {
        let geometry = DockGeometry::compute((2560, 0, 4480, 1080), 1080, 400.0, MEDIUM, 1.0);
        assert!(geometry.holds(3000, 500));
        assert!(geometry.holds(3000, 1080), "the bottom edge, where a popover rests");
        assert!(!geometry.holds(1000, 500), "the primary screen on the left");
        assert!(!geometry.holds(4480, 500), "past the right edge");
    }

    #[test]
    fn a_minimised_window_goes_to_its_icon_or_to_the_edge_below_it() {
        let geometry = DockGeometry::compute(SCREEN, 1440, 400.0, MEDIUM, 1.5);
        let shown = geometry.neck(-100.0, 40.0, true);
        assert_eq!((shown.center, shown.half_width), (1130.0, 30.0));
        assert_eq!(shown.y, (1440.0 + 1353.0) / 2.0);
        assert_eq!(geometry.neck(-100.0, 40.0, false).y, 1440.0);
    }

    #[test]
    fn the_bottom_edge_spans_the_whole_monitor() {
        let geometry = DockGeometry::compute(SCREEN, 1440, 400.0, MEDIUM, 1.0);
        assert!(geometry.is_at_bottom_edge(10, 1439));
        assert!(geometry.is_at_bottom_edge(2550, 1438));
        assert!(!geometry.is_at_bottom_edge(10, 1430));
    }
}
