/** The drawings worked out from numbers: curves and halftone skies. Pure. */
import type { Sky } from "../../../shared/types";

/** How many readings a curve shows at most. */
export const HISTORY_LENGTH = 40;

/**
 * A smooth line through `values` in a 100 by 100 box (y down). It takes the
 * whole width from the first reading on, rather than leave a fresh widget
 * empty for a minute; then the oldest readings fall out on the left. Each step
 * eases between its two readings, so the curve never goes past them, as a
 * spline would.
 */
export function curvePath(values: readonly number[], max: number): string {
  const latest = values.slice(-HISTORY_LENGTH);
  // A single reading is a level line.
  const shown = latest.length === 1 ? [...latest, ...latest] : latest;
  const step = 100 / (shown.length - 1);
  const round = (value: number) => Number(value.toFixed(2));
  const points = shown.map((value, index) => ({
    x: round(index * step),
    y: round(100 - (Math.min(Math.max(value, 0), max) / max) * 100),
  }));
  const [first, ...rest] = points;
  if (!first) return "";
  let previous = first;
  const curves = rest.map((point) => {
    const middle = round((previous.x + point.x) / 2);
    const curve = `C${middle} ${previous.y} ${middle} ${point.y} ${point.x} ${point.y}`;
    previous = point;
    return curve;
  });
  return `M${first.x} ${first.y}${curves.join("")}`;
}

/** The same curve, closed along the bottom: its area. */
export function areaPath(values: readonly number[], max: number): string {
  const line = curvePath(values, max);
  if (!line) return "";
  const start = line.slice(1, line.indexOf(" "));
  return `${line}L100 100L${start} 100Z`;
}

/** Traffic has no ceiling of its own: the highest reading shown, and never a flat line blown up. */
export function trafficCeiling(...series: readonly (readonly number[])[]): number {
  const floor = 100 * 1024;
  return Math.max(floor, ...series.flatMap((values) => values.slice(-HISTORY_LENGTH))) * 1.15;
}

export interface Dot {
  x: number;
  y: number;
  /** 0 to 1: the share of its cell the dot fills. */
  size: number;
  /** Sun, moon and lightning take the accent. */
  lit: boolean;
}

export const DOT_COLUMNS = 25;
export const DOT_ROWS = 17;

interface Disc {
  x: number;
  y: number;
  r: number;
}

const CLOUD: readonly Disc[] = [
  { x: 7.2, y: 8.2, r: 3.6 },
  { x: 12.6, y: 5.8, r: 5 },
  { x: 17.8, y: 8, r: 3.8 },
];
const CLOUD_BASE = { left: 7, right: 18, top: 6.5, bottom: 11.6 };
/** The light comes from the top left: dots there are smaller, as paper shows through. */
const SHADE_FROM = { x: 8, y: 2 };

const within = (x: number, y: number, disc: Disc) => Math.hypot(x - disc.x, y - disc.y) <= disc.r;

function inCloud(x: number, y: number): boolean {
  const onBase = x >= CLOUD_BASE.left && x <= CLOUD_BASE.right && y >= CLOUD_BASE.top && y <= CLOUD_BASE.bottom;
  return onBase || CLOUD.some((disc) => within(x, y, disc));
}

/** Rain falls in slanted columns, snow in staggered flakes. */
function fallSize(sky: Sky, x: number, y: number): number {
  if (y < 13 || x < 6 || x > 19) return 0;
  if (sky === "rain") return (x + y) % 3 === 0 ? 0.5 : 0;
  if (sky === "drizzle") return (x + y) % 4 === 0 && y % 2 === 1 ? 0.42 : 0;
  if (sky === "snow") return y % 2 === 1 && (x + (y - 13) / 2) % 3 === 0 ? 0.66 : 0;
  return 0;
}

const BOLT = new Set(["13,12", "12,13", "13,13", "11,14", "12,14", "13,14", "14,14", "12,15", "13,15", "12,16"]);

/** The sky as a halftone picture, like a small printed pictogram. */
export function skyDots(sky: Sky, daylight: boolean): Dot[] {
  const dots: Dot[] = [];
  const add = (x: number, y: number, size: number, lit = false) => {
    if (size > 0) dots.push({ x, y, size, lit });
  };
  const alone: Disc = { x: 12, y: 8, r: 6.6 };
  const behind: Disc = { x: 18.8, y: 4.6, r: 5.6 };
  const bite: Disc = { x: 15.4, y: 5.6, r: 5.8 };
  for (let y = 0; y < DOT_ROWS; y += 1) {
    for (let x = 0; x < DOT_COLUMNS; x += 1) {
      if (sky === "clear") {
        const shown = within(x, y, alone) && (daylight || !within(x, y, bite));
        add(x, y, shown ? 0.82 : 0, true);
        continue;
      }
      if (sky === "fog") {
        const drift = Math.floor(y / 3) % 2 === 0 ? 0 : 3;
        add(x, y, y % 3 === 1 && x > 2 + drift && x < 19 + drift ? 0.6 : 0);
        continue;
      }
      if (sky === "storm" && BOLT.has(`${x},${y}`)) {
        add(x, y, 0.86, true);
        continue;
      }
      if (inCloud(x, y)) {
        const shade = Math.min(1, Math.hypot(x - SHADE_FROM.x, y - SHADE_FROM.y) / 13);
        add(x, y, 0.34 + 0.5 * shade);
        continue;
      }
      // A free ring around the cloud keeps the two shapes apart.
      const clear = ![-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => inCloud(x + dx, y + dy)));
      if (sky === "partlyCloudy" && clear && within(x, y, behind)) add(x, y, 0.82, true);
      else add(x, y, fallSize(sky, x, y));
    }
  }
  return dots;
}
