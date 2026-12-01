/** One wheel notch or arrow key: Windows' own volume step. */
export const LEVEL_STEP = 0.02;
/** Page Up / Page Down. */
export const LEVEL_PAGE = 0.1;

export function clampLevel(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Snaps to whole percents, as Windows shows them. */
export function roundLevel(value: number): number {
  return Math.round(clampLevel(value) * 100) / 100;
}

/** The level under the pointer on a track spanning `left` to `left + width`. */
export function levelAt(clientX: number, left: number, width: number): number {
  if (width <= 0) return 0;
  return roundLevel((clientX - left) / width);
}

/** The level a key gives, or null for keys the slider ignores. */
export function levelForKey(value: number, key: string): number | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      return roundLevel(value + LEVEL_STEP);
    case "ArrowLeft":
    case "ArrowDown":
      return roundLevel(value - LEVEL_STEP);
    case "PageUp":
      return roundLevel(value + LEVEL_PAGE);
    case "PageDown":
      return roundLevel(value - LEVEL_PAGE);
    case "Home":
      return 0;
    case "End":
      return 1;
    default:
      return null;
  }
}

/** The level after one wheel turn (`deltaY` < 0: away from the user, louder). */
export function levelForWheel(value: number, deltaY: number): number {
  if (deltaY === 0) return value;
  return roundLevel(value + (deltaY < 0 ? LEVEL_STEP : -LEVEL_STEP));
}
