//! Evening mode: whether a given time falls in the evening. Pure, so it is
//! unit tested without a clock.

const MINUTES_PER_DAY: u32 = 24 * 60;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Period {
    Morning,
    Evening,
}

/// The period whose start time came last before `now` (all in minutes after
/// midnight). Works whichever order the two times are in, across midnight.
pub fn period_at(now: u32, morning: u32, evening: u32) -> Period {
    if morning % MINUTES_PER_DAY == evening % MINUTES_PER_DAY {
        return Period::Morning;
    }
    let since = |start: u32| (now % MINUTES_PER_DAY + MINUTES_PER_DAY - start % MINUTES_PER_DAY) % MINUTES_PER_DAY;
    if since(evening) < since(morning) {
        Period::Evening
    } else {
        Period::Morning
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MORNING: u32 = 7 * 60;
    const EVENING: u32 = 20 * 60;

    #[test]
    fn evening_runs_from_its_time_until_the_morning() {
        assert_eq!(period_at(21 * 60, MORNING, EVENING), Period::Evening);
        assert_eq!(period_at(EVENING, MORNING, EVENING), Period::Evening, "starts on the minute");
        assert_eq!(period_at(3 * 60, MORNING, EVENING), Period::Evening, "after midnight");
        assert_eq!(period_at(MORNING, MORNING, EVENING), Period::Morning);
        assert_eq!(period_at(12 * 60, MORNING, EVENING), Period::Morning);
    }

    #[test]
    fn works_with_an_evening_after_midnight() {
        // Evening at 01:00, morning at 09:00.
        assert_eq!(period_at(2 * 60, 9 * 60, 60), Period::Evening);
        assert_eq!(period_at(23 * 60, 9 * 60, 60), Period::Morning);
    }

    #[test]
    fn equal_times_mean_no_evening() {
        assert_eq!(period_at(0, 600, 600), Period::Morning);
    }
}
