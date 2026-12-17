/** Things standing on an arc of a circle, as the days do over the horizon. Pure. */
export interface ArcPlace {
  x: number;
  y: number;
  /** Degrees, to stand upright on the arc. */
  tilt: number;
}

/**
 * `count` places from one end of `width` to the other, on an arc whose middle
 * rises `rise` pixels above its ends. y is 0 at the top of the arc.
 */
export function arcPlaces(count: number, width: number, rise: number): ArcPlace[] {
  const radius = (width * width) / (8 * rise) + rise / 2;
  const half = Math.asin(width / (2 * radius));
  return Array.from({ length: count }, (_, index) => {
    const angle = count > 1 ? -half + (2 * half * index) / (count - 1) : 0;
    return {
      x: width / 2 + radius * Math.sin(angle),
      y: radius * (1 - Math.cos(angle)),
      tilt: (angle * 180) / Math.PI,
    };
  });
}

/** The arc itself, as an SVG path from its first place to its last. */
export function arcPath(width: number, rise: number): string {
  const radius = (width * width) / (8 * rise) + rise / 2;
  return `M0 ${rise}A${radius} ${radius} 0 0 1 ${width} ${rise}`;
}
