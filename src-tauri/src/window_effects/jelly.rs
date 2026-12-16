//! The wobble: a window as a sheet of 4 x 4 masses tied by springs. The one
//! nearest to the hand follows the window, the others trail and swing back.
//! Pure, unit tested.

use super::mesh::Point;
use super::Frame;

/// Cells the window is cut into on each side. Every one draws the live
/// window again, and with more of them the difference no longer shows.
pub const CELLS: usize = 5;

const SIDE: usize = 4;
const COUNT: usize = SIDE * SIDE;
/// Between neighbours: how fast a push travels through the sheet.
const STIFFNESS: f32 = 900.0;
/// Towards its place in the window: how fast the sheet comes back.
const HOMING: f32 = 90.0;
/// How soon the swings die out.
const DAMPING: f32 = 9.0;
/// The springs are followed in steps this short (seconds), or they explode.
const STEP: f32 = 0.002;
/// A late frame never makes the sheet jump.
const LONGEST_FRAME: f32 = 0.05;
/// Below this much movement (px), nobody sees the sheet move any more.
const CALM: f32 = 0.6;
/// A moving mass counts as that much displacement per px/s.
const SPEED_WEIGHT: f32 = 0.02;

pub struct Jelly {
    positions: [Point; COUNT],
    velocities: [Point; COUNT],
    held: usize,
}

fn rest(index: usize, frame: Frame) -> Point {
    let along = |step: usize| step as f32 / (SIDE - 1) as f32;
    (frame.left + frame.width * along(index % SIDE), frame.top + frame.height * along(index / SIDE))
}

fn neighbours(index: usize) -> impl Iterator<Item = usize> {
    let (x, y) = (index % SIDE, index / SIDE);
    [
        (x > 0).then(|| index - 1),
        (x + 1 < SIDE).then(|| index + 1),
        (y > 0).then(|| index - SIDE),
        (y + 1 < SIDE).then(|| index + SIDE),
    ]
    .into_iter()
    .flatten()
}

impl Jelly {
    /// At rest over the window, held at `hand`.
    pub fn new(frame: Frame, hand: Point) -> Self {
        let mut jelly = Self {
            positions: std::array::from_fn(|index| rest(index, frame)),
            velocities: [(0.0, 0.0); COUNT],
            held: 0,
        };
        jelly.hold(frame, hand);
        jelly
    }

    /// The hand took the window at this point of the screen.
    pub fn hold(&mut self, frame: Frame, (x, y): Point) {
        let nearest = |offset: f32, length: f32| {
            ((offset / length.max(1.0)).clamp(0.0, 1.0) * (SIDE - 1) as f32).round() as usize
        };
        self.held = nearest(y - frame.top, frame.height) * SIDE + nearest(x - frame.left, frame.width);
    }

    /// The window changed size (pulled off the top edge, another screen's
    /// scale): the sheet takes its new shape and keeps its swing.
    pub fn reshape(&mut self, from: Frame, to: Frame) {
        for (index, position) in self.positions.iter_mut().enumerate() {
            let (old, new) = (rest(index, from), rest(index, to));
            *position = (new.0 + position.0 - old.0, new.1 + position.1 - old.1);
        }
    }

    /// `seconds` later, the window now being at `frame`.
    pub fn advance(&mut self, frame: Frame, seconds: f32) {
        let mut left = seconds.clamp(0.0, LONGEST_FRAME);
        while left > 0.0 {
            let step = left.min(STEP);
            left -= step;
            self.step(frame, step);
        }
    }

    fn step(&mut self, frame: Frame, seconds: f32) {
        let before = self.positions;
        for index in 0..COUNT {
            let home = rest(index, frame);
            if index == self.held {
                self.positions[index] = home;
                self.velocities[index] = (0.0, 0.0);
                continue;
            }
            let (x, y) = before[index];
            let mut force = ((home.0 - x) * HOMING, (home.1 - y) * HOMING);
            for other in neighbours(index) {
                let other_home = rest(other, frame);
                force.0 += STIFFNESS * (before[other].0 - x - (other_home.0 - home.0));
                force.1 += STIFFNESS * (before[other].1 - y - (other_home.1 - home.1));
            }
            let velocity = &mut self.velocities[index];
            velocity.0 += (force.0 - DAMPING * velocity.0) * seconds;
            velocity.1 += (force.1 - DAMPING * velocity.1) * seconds;
            self.positions[index] = (x + velocity.0 * seconds, y + velocity.1 * seconds);
        }
    }

    /// The sheet is back on the window, and still.
    pub fn is_calm(&self, frame: Frame) -> bool {
        (0..COUNT).all(|index| {
            let (home, (x, y), (vx, vy)) = (rest(index, frame), self.positions[index], self.velocities[index]);
            (x - home.0).abs().max((y - home.1).abs()) + (vx.abs() + vy.abs()) * SPEED_WEIGHT < CALM
        })
    }

    /// Where the point (`u`, `v`) of the window is, both 0 to 1: the masses
    /// are the control points of a smooth surface (Bezier).
    pub fn point(&self, u: f32, v: f32) -> Point {
        let weights = |t: f32| {
            let s = 1.0 - t;
            [s * s * s, 3.0 * t * s * s, 3.0 * t * t * s, t * t * t]
        };
        let (across, down) = (weights(u), weights(v));
        let mut point = (0.0, 0.0);
        for (index, (x, y)) in self.positions.iter().enumerate() {
            let weight = across[index % SIDE] * down[index / SIDE];
            point.0 += weight * x;
            point.1 += weight * y;
        }
        point
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FRAME: Frame = Frame { left: 200.0, top: 100.0, width: 900.0, height: 600.0 };
    const TITLE: Point = (650.0, 110.0);
    const FRAME_TIME: f32 = 1.0 / 60.0;

    fn moved(x: f32, y: f32) -> Frame {
        Frame { left: FRAME.left + x, top: FRAME.top + y, ..FRAME }
    }

    fn assert_near(actual: Point, expected: Point) {
        let near = (actual.0 - expected.0).abs() < 0.6 && (actual.1 - expected.1).abs() < 0.6;
        assert!(near, "{actual:?} instead of {expected:?}");
    }

    #[test]
    fn at_rest_it_is_exactly_the_window() {
        let jelly = Jelly::new(FRAME, TITLE);
        assert!(jelly.is_calm(FRAME));
        assert_near(jelly.point(0.0, 0.0), (200.0, 100.0));
        assert_near(jelly.point(1.0, 1.0), (1100.0, 700.0));
        assert_near(jelly.point(0.25, 0.5), (425.0, 400.0));
    }

    #[test]
    fn the_far_side_trails_behind_the_hand() {
        let mut jelly = Jelly::new(FRAME, TITLE);
        jelly.advance(moved(80.0, 0.0), FRAME_TIME);
        let top = jelly.point(0.66, 0.0).0 - (200.0 + 0.66 * 900.0);
        let bottom = jelly.point(0.66, 1.0).0 - (200.0 + 0.66 * 900.0);
        assert!(top > bottom, "top moved {top}, bottom {bottom}");
        assert!(!jelly.is_calm(moved(80.0, 0.0)));
    }

    #[test]
    fn let_go_it_settles_on_the_window_within_two_seconds() {
        let mut jelly = Jelly::new(FRAME, TITLE);
        let end = moved(300.0, 150.0);
        let frames = (1..=120).find(|_| {
            jelly.advance(end, FRAME_TIME);
            jelly.is_calm(end)
        });
        assert!(frames.is_some(), "still moving after two seconds");
        assert_near(jelly.point(1.0, 1.0), (1400.0, 850.0));
    }

    #[test]
    fn shaken_hard_with_late_frames_it_stays_finite_and_near() {
        let mut jelly = Jelly::new(FRAME, TITLE);
        for frame in 0..400 {
            let side = if frame % 2 == 0 { 400.0 } else { -400.0 };
            jelly.advance(moved(side, -side), 0.3);
            let (x, y) = jelly.point(1.0, 1.0);
            assert!(x.abs() < 5000.0 && y.abs() < 5000.0, "({x}, {y})");
        }
    }

    #[test]
    fn a_new_size_keeps_it_calm() {
        let mut jelly = Jelly::new(FRAME, TITLE);
        let smaller = Frame { left: 400.0, top: 100.0, width: 500.0, height: 300.0 };
        jelly.reshape(FRAME, smaller);
        assert!(jelly.is_calm(smaller));
    }
}
