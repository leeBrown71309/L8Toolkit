/**
 * A track's progress drawn as a sound wave. Windows does not hand out the
 * sound of a track ahead of time: the bars are invented, but always the same
 * for the same track. Pure.
 */

/** Fowler-Noll-Vo: short, and enough to tell titles apart. */
function hashOf(text: string): number {
  let hash = 0x811c9dc5;
  for (const character of text) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Numbers between 0 and 1 that follow from `seed` (mulberry32). */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const SMALLEST = 0.16;

/** Heights from 0 to 1: louder and quieter passages, with sharp differences between neighbours. */
export function waveformBars(track: string, count: number): number[] {
  const random = randomFrom(hashOf(track));
  const phases = [random(), random(), random()].map((value) => value * Math.PI * 2);
  return Array.from({ length: count }, (_, index) => {
    const at = index / Math.max(1, count - 1);
    const [slow = 0, medium = 0, fast = 0] = phases;
    const passage =
      0.62 +
      0.2 * Math.sin(at * Math.PI * 4 + slow) +
      0.12 * Math.sin(at * Math.PI * 11 + medium) +
      0.06 * Math.sin(at * Math.PI * 23 + fast);
    // A track comes in and fades out.
    const edges = Math.min(1, 0.35 + Math.min(at, 1 - at) * 9);
    return Math.min(1, Math.max(SMALLEST, passage * edges * (0.35 + 0.95 * random())));
  });
}

/** One upright line per bar, centred on the height, as a single SVG path. */
export function waveformPath(bars: readonly number[], step: number, height: number): string {
  const round = (value: number) => Math.round(value * 10) / 10;
  return bars
    .map((bar, index) => {
      const half = (bar * height) / 2;
      const x = round(step * (index + 0.5));
      return `M${x} ${round(height / 2 - half)}V${round(height / 2 + half)}`;
    })
    .join("");
}
