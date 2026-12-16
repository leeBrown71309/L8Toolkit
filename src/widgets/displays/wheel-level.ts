/** What one notch of a regular mouse wheel scrolls (CSS px). */
const NOTCH_DELTA = 100;
/** Line mode (rare on Windows): one line is about a third of a notch. */
const LINE_DELTA = NOTCH_DELTA / 3;
/** Percents per notch: from dark to full in twenty notches. */
export const PERCENTS_PER_NOTCH = 5;
/** A pause this long starts a new gesture: leftovers of the last one are dropped. */
const GESTURE_GAP_MS = 350;

/** The parts of a WheelEvent that matter here. */
export interface WheelTurn {
  deltaY: number;
  /** `deltaMode` is in lines, not pixels. */
  inLines: boolean;
  /** Milliseconds, from any fixed origin. */
  at: number;
}

/**
 * Turns wheel events into levels from 0 to 100, up when the wheel turns away
 * from the user. In proportion to the distance rather than one step per
 * event: a touchpad sends many small ones, and a notch is less than 100 px on
 * some screen scales. What is left under one percent waits for the next event.
 */
export function createWheelLevel(): (level: number, turn: WheelTurn) => number {
  let rest = 0;
  let lastAt = Number.NEGATIVE_INFINITY;
  return (level, { deltaY, inLines, at }) => {
    const percents = (-deltaY * (inLines ? LINE_DELTA : 1) * PERCENTS_PER_NOTCH) / NOTCH_DELTA;
    if (at - lastAt > GESTURE_GAP_MS || rest * percents < 0) rest = 0;
    lastAt = at;
    rest += percents;
    const whole = Math.trunc(rest);
    rest -= whole;
    return Math.min(100, Math.max(0, level + whole));
  };
}
