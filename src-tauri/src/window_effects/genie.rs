//! The genie: a window poured into its icon in the dock, or out of it. Pure,
//! unit tested.

use super::mesh::Point;
use super::Frame;

/// Rows the window is cut into: enough for its sides to look like curves.
pub const ROWS: usize = 40;

/// The neck the window goes through: its icon in the dock, physical px.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Neck {
    pub center: f32,
    pub half_width: f32,
    pub y: f32,
}

/// The window leans towards the icon first, then slides into it.
const LEAN_UNTIL: f32 = 0.45;
const SLIDE_FROM: f32 = 0.2;

fn smooth(value: f32) -> f32 {
    let value = value.clamp(0.0, 1.0);
    value * value * (3.0 - 2.0 * value)
}

/// Where the point (`u`, `v`) of the window, both 0 to 1 from its top left
/// corner, is at `progress`: 0 the window in place, 1 all of it in the icon.
pub fn point(u: f32, v: f32, progress: f32, window: Frame, neck: Neck) -> Point {
    let lean = smooth(progress / LEAN_UNTIL);
    let slide = smooth((progress - SLIDE_FROM) / (1.0 - SLIDE_FROM));
    let bottom = window.top + window.height;
    let depth = (neck.y - window.top).max(1.0);
    let y = window.top + v * (window.height + lean * (neck.y - bottom)) + slide * depth;
    // What reached the icon is inside it.
    let y = y.min(neck.y.max(window.top));
    let narrowing = lean * smooth((y - window.top) / depth);
    let towards = |from: f32, to: f32| from + (to - from) * narrowing;
    let left = towards(window.left, neck.center - neck.half_width);
    let right = towards(window.left + window.width, neck.center + neck.half_width);
    (left + u * (right - left), y)
}

#[cfg(test)]
mod tests {
    use super::*;

    const WINDOW: Frame = Frame { left: 100.0, top: 50.0, width: 800.0, height: 500.0 };
    const NECK: Neck = Neck { center: 700.0, half_width: 20.0, y: 1050.0 };

    #[test]
    fn it_starts_exactly_on_the_window() {
        assert_eq!(point(0.0, 0.0, 0.0, WINDOW, NECK), (100.0, 50.0));
        assert_eq!(point(1.0, 1.0, 0.0, WINDOW, NECK), (900.0, 550.0));
        assert_eq!(point(0.5, 0.5, 0.0, WINDOW, NECK), (500.0, 300.0));
    }

    #[test]
    fn it_ends_entirely_in_the_icon() {
        for (u, v) in [(0.0, 0.0), (1.0, 0.0), (0.0, 1.0), (1.0, 1.0)] {
            let (x, y) = point(u, v, 1.0, WINDOW, NECK);
            assert!((680.0..=720.0).contains(&x), "x {x}");
            assert!((y - 1050.0).abs() < 0.01, "y {y}");
        }
    }

    #[test]
    fn rows_never_cross_and_never_pass_the_icon() {
        for step in 0..=20 {
            let progress = step as f32 / 20.0;
            let rows: Vec<f32> =
                (0..=ROWS).map(|row| point(0.0, row as f32 / ROWS as f32, progress, WINDOW, NECK).1).collect();
            assert!(rows.windows(2).all(|pair| pair[0] <= pair[1] + 0.001), "at {progress}");
            assert!(rows.iter().all(|&y| y <= 1050.0));
        }
    }

    #[test]
    fn a_maximised_window_touching_the_bottom_edge_works_too() {
        let full = Frame { left: 0.0, top: 0.0, width: 1920.0, height: 1080.0 };
        let neck = Neck { y: 1080.0, ..NECK };
        assert_eq!(point(1.0, 1.0, 0.0, full, neck), (1920.0, 1080.0));
        assert!((point(0.0, 0.0, 1.0, full, neck).1 - 1080.0).abs() < 0.01);
    }
}
