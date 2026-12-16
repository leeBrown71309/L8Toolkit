//! The mesh a window is drawn on: cells of its picture, each one stretched
//! onto four points. Pure arithmetic, unit tested.

pub type Point = (f32, f32);
/// Top left, top right, bottom right, bottom left.
pub type Quad = [Point; 4];
/// Row vectors: a point is multiplied on the left.
pub type Matrix = [[f32; 4]; 4];

/// The perspective that lays a `width` x `height` rectangle (its top left
/// corner at the origin) exactly onto a quad. Neighbour cells share two
/// corners, and so the whole edge between them: no seam.
pub fn projection(width: f32, height: f32, quad: &Quad) -> Matrix {
    let [(x0, y0), (x1, y1), (x2, y2), (x3, y3)] = *quad;
    let (dx1, dx2, dx3) = (x1 - x2, x3 - x2, x0 - x1 + x2 - x3);
    let (dy1, dy2, dy3) = (y1 - y2, y3 - y2, y0 - y1 + y2 - y3);
    let determinant = dx1 * dy2 - dx2 * dy1;
    // A flat cell (squeezed into a line) has no perspective to speak of.
    let (g, h) = if determinant.abs() < 1e-6 {
        (0.0, 0.0)
    } else {
        ((dx3 * dy2 - dx2 * dy3) / determinant, (dx1 * dy3 - dx3 * dy1) / determinant)
    };
    let (width, height) = (width.max(1.0), height.max(1.0));
    [
        [(x1 - x0 + g * x1) / width, (y1 - y0 + g * y1) / width, 0.0, g / width],
        [(x3 - x0 + h * x3) / height, (y3 - y0 + h * y3) / height, 0.0, h / height],
        [0.0, 0.0, 1.0, 0.0],
        [x0, y0, 0.0, 1.0],
    ]
}

/// Where cell `index` of `count` begins and ends along a side of `length` pixels.
pub fn span(length: i32, index: usize, count: usize) -> (i32, i32) {
    let at = |index: usize| (i64::from(length) * index as i64 / count.max(1) as i64) as i32;
    (at(index), at(index + 1))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn apply(matrix: &Matrix, (x, y): Point) -> Point {
        let along = |column: usize| x * matrix[0][column] + y * matrix[1][column] + matrix[3][column];
        (along(0) / along(3), along(1) / along(3))
    }

    fn assert_near(actual: Point, expected: Point) {
        let near = (actual.0 - expected.0).abs() < 0.01 && (actual.1 - expected.1).abs() < 0.01;
        assert!(near, "{actual:?} instead of {expected:?}");
    }

    #[test]
    fn the_corners_land_on_the_quad() {
        let quad = [(10.0, 20.0), (210.0, 40.0), (180.0, 140.0), (30.0, 110.0)];
        let matrix = projection(100.0, 50.0, &quad);
        for (corner, expected) in [(0.0, 0.0), (100.0, 0.0), (100.0, 50.0), (0.0, 50.0)].into_iter().zip(quad) {
            assert_near(apply(&matrix, corner), expected);
        }
    }

    #[test]
    fn an_undeformed_cell_is_only_moved() {
        let matrix = projection(100.0, 50.0, &[(5.0, 7.0), (105.0, 7.0), (105.0, 57.0), (5.0, 57.0)]);
        assert_near(apply(&matrix, (40.0, 10.0)), (45.0, 17.0));
    }

    #[test]
    fn a_cell_squeezed_flat_stays_finite() {
        let matrix = projection(100.0, 50.0, &[(0.0, 9.0), (40.0, 9.0), (40.0, 9.0), (0.0, 9.0)]);
        assert!(matrix.iter().flatten().all(|value| value.is_finite()));
    }

    #[test]
    fn cells_cover_a_side_without_hole_or_overlap() {
        let spans: Vec<(i32, i32)> = (0..7).map(|index| span(100, index, 7)).collect();
        assert_eq!(spans[0].0, 0);
        assert_eq!(spans[6].1, 100);
        assert!(spans.windows(2).all(|pair| pair[0].1 == pair[1].0));
    }
}
