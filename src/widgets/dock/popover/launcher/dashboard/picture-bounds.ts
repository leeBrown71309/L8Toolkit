/** Empty room around a figure, as shares (0 to 1) of the picture's sides. */
export interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Below this a pixel is a trace of the cut-out, not the figure. */
const VISIBLE_ALPHA = 24;
const ALPHA_OFFSET = 3;
const CHANNELS = 4;

/**
 * The transparent room around what is drawn in an RGBA image; null when
 * nothing is. Cut-out pictures often keep wide empty margins: without them
 * the figure really stands on the panel's edge and comes out of its top.
 */
export function transparentMargins(pixels: ArrayLike<number>, width: number, height: number): Margins | null {
  let top = height;
  let bottom = -1;
  let left = width;
  let right = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if ((pixels[(y * width + x) * CHANNELS + ALPHA_OFFSET] ?? 0) < VISIBLE_ALPHA) continue;
      top = Math.min(top, y);
      bottom = y;
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
  }
  if (bottom < 0) return null;
  return {
    top: top / height,
    right: (width - 1 - right) / width,
    bottom: (height - 1 - bottom) / height,
    left: left / width,
  };
}
