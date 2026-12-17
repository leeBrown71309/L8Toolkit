import { FPS } from "./theme";

/**
 * The music's grid, in video frames: 120 BPM at 30 fps. It must agree with
 * `audio/compose-music.py` (BPM, INTRO_BARS, GROOVE_BARS, TAIL_SECONDS).
 */
export const BEAT = 15;
export const BAR = 4 * BEAT;

/** The riser before the beat comes in. */
export const GROOVE_START = 2 * BAR;
/** The second crash: the Start panel lands on it (SECTIONS in compose-music.py). */
export const DROP = GROOVE_START + 11 * BAR;
/** The third: the widget galleries start on it. */
export const WIDGETS_DROP = GROOVE_START + 19 * BAR;
/** The last hit, then the music rings out. */
export const FINAL_HIT = GROOVE_START + 34 * BAR;
export const TOTAL_FRAMES = FINAL_HIT + 6 * FPS;

export const beats = (count: number) => count * BEAT;
export const bars = (count: number) => count * BAR;
