import type { DrawnRect } from "../../shared/types";

/**
 * The status area's silhouette, in CSS px from its window's top left.
 *
 * It hangs from the top edge of the screen, in the notch's own language:
 * concave shoulders where it meets an edge above it, rounded corners below.
 * Its lower contour is a step function of x — the pill's depth, deeper under
 * the tongue (hover) or the panel. Going down, a step is a shoulder, a
 * straight side and a corner; going up, the same mirrored. Under the tongue,
 * the shoulders are the fillets joining it to the pill. When the tongue
 * reaches an end of the pill, that end goes straight down into it.
 *
 * The contour always has the same four steps (pill left, tongue left, tongue
 * right, pill right; unused ones are flat): the path keeps one structure, so
 * the browser interpolates it (CSS transitions on `d` and `clip-path`).
 */
export type StatusMode = "idle" | "hover" | "panel";

/** One step of the contour, from depth `from` to depth `to`. */
export interface ContourStep {
  x: number;
  from: number;
  to: number;
  /** Concave radius where the step leaves (down) or meets (up) the edge above. */
  shoulder: number;
  /** Convex radius at the step's lower end. */
  corner: number;
}

export interface StatusShape {
  steps: [ContourStep, ContourStep, ContourStep, ContourStep];
  /** Straight part of the pill's top tier, where the items sit. */
  pillLeft: number;
  pillRight: number;
  /** Straight bottom of the tongue (or the panel); null without one. */
  tongue: { left: number; right: number; bottom: number } | null;
}

export const PILL_HEIGHT = 28;
/** Space between the pill's right shoulder and the screen's right edge. */
export const PILL_MARGIN = 10;
/** The narrowest open panel (its content stays readable); otherwise as wide as the pill. */
export const PANEL_WIDTH = 288;
/**
 * The widest open panel. A pill holding many items is wider: the panel then
 * hangs under its right end, and the rest of the pill keeps its height.
 */
export const PANEL_MAX_WIDTH = 360;
/** The notch's radii: shoulders, the pill's and tongue's corners, the panel's. */
const SHOULDER = 8;
const CORNER = 12;
const PANEL_CORNER = 22;
/** Under this much straight edge between two steps, they merge into one. */
const MIN_STRAIGHT = 10;
/** Nothing is drawn closer than this to the window's left edge. */
const WINDOW_PADDING = 8;
/** Kappa: a cubic Bézier through these control points draws a quarter circle. */
const KAPPA = 0.5523;

export interface GeometryInput {
  windowWidth: number;
  mode: StatusMode;
  /** False: folded into the screen's edge (switched off, or hidden at rest). */
  present: boolean;
  /** Width the pill's items need. */
  pillContentWidth: number;
  /** Horizontal centre of the hovered (or last hovered) item. */
  anchorX: number;
  /** Size of the tongue's content (hover). */
  tongueContent: { width: number; height: number };
  /** Height of the panel's content, under the pill. */
  panelHeight: number;
}

/** The radii a step of this height can hold (a short step gets smaller ones). */
function radii(height: number, corner: number): { shoulder: number; corner: number } {
  const span = Math.abs(height);
  const shoulder = Math.min(SHOULDER, span / 2);
  return { shoulder, corner: Math.min(corner, span - shoulder) };
}

export function stepWidth(part: ContourStep): number {
  return part.shoulder + part.corner;
}

function step(x: number, from: number, to: number, corner = CORNER): ContourStep {
  return { x, from, to, ...radii(to - from, corner) };
}

/** Width of a step of this height with these radii, before it is placed. */
function widthOf(height: number, corner = CORNER): number {
  const { shoulder, corner: round } = radii(height, corner);
  return shoulder + round;
}

function flat(x: number, depth: number): ContourStep {
  return { x, from: depth, to: depth, shoulder: 0, corner: 0 };
}

/** Right end of the pill's straight part: its right step and the margin are outside it. */
export function pillRightEdge(windowWidth: number): number {
  return windowWidth - PILL_MARGIN - widthOf(PILL_HEIGHT);
}

/**
 * The open panel: exactly as wide as the pill (no empty strip before its
 * first item), never narrower than PANEL_WIDTH nor wider than PANEL_MAX_WIDTH.
 */
export function panelWidth(windowWidth: number, pillContentWidth: number): number {
  const right = pillRightEdge(windowWidth);
  const wanted = Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_WIDTH, pillContentWidth));
  return Math.min(right - WINDOW_PADDING - SHOULDER - PANEL_CORNER, wanted);
}

function idleShape(right: number, left: number, anchorX: number): StatusShape {
  const anchor = Math.min(right, Math.max(left, anchorX));
  return {
    steps: [step(left - widthOf(PILL_HEIGHT), 0, PILL_HEIGHT), flat(anchor, PILL_HEIGHT), flat(anchor, PILL_HEIGHT), step(right, PILL_HEIGHT, 0)],
    pillLeft: left,
    pillRight: right,
    tongue: null,
  };
}

function panelShape(input: GeometryInput, right: number, naturalLeft: number): StatusShape {
  const left = right - panelWidth(input.windowWidth, input.pillContentWidth);
  const bottom = PILL_HEIGHT + Math.max(0, input.panelHeight);
  const between = widthOf(bottom - PILL_HEIGHT, PANEL_CORNER);
  // The pill reaches well past the panel: it keeps its height there, and the
  // panel hangs from its right end with its own curve.
  if (left - between >= naturalLeft + MIN_STRAIGHT) {
    return {
      steps: [
        step(naturalLeft - widthOf(PILL_HEIGHT), 0, PILL_HEIGHT),
        step(left - between, PILL_HEIGHT, bottom, PANEL_CORNER),
        flat(right, bottom),
        step(right, bottom, 0, PANEL_CORNER),
      ],
      pillLeft: naturalLeft,
      pillRight: right,
      tongue: { left, right, bottom },
    };
  }
  return {
    steps: [
      step(left - widthOf(bottom, PANEL_CORNER), 0, bottom, PANEL_CORNER),
      flat(left, bottom),
      flat(right, bottom),
      step(right, bottom, 0, PANEL_CORNER),
    ],
    pillLeft: left,
    pillRight: right,
    tongue: { left, right, bottom },
  };
}

function hoverShape(input: GeometryInput, right: number, naturalLeft: number): StatusShape {
  const tongueHeight = Math.max(0, input.tongueContent.height);
  const bottom = PILL_HEIGHT + tongueHeight;
  const between = widthOf(tongueHeight);
  const lowest = WINDOW_PADDING + widthOf(bottom);
  const width = Math.min(input.tongueContent.width, right - lowest);
  // Where the tongue can hang as a small notch of its own, with its fillets
  // and a straight bit of pill on both sides.
  const earliest = naturalLeft + MIN_STRAIGHT + between;
  const latest = right - MIN_STRAIGHT - between - width;
  // Centred under the item; slid inward rather than merged with an end when
  // it fits under the pill; never past the pill's right end nor the window's left.
  const centred = input.anchorX - width / 2;
  const inward = earliest <= latest ? Math.min(latest, Math.max(earliest, centred)) : centred;
  let tongueLeft = Math.max(lowest, Math.min(inward, right - width));
  let tongueRight = tongueLeft + width;

  // Left: room for the pill's corner, a straight bit and the tongue's own
  // step? Otherwise the pill's end goes straight down into the tongue.
  const mergeLeft = tongueLeft - between < naturalLeft + MIN_STRAIGHT;
  if (mergeLeft) tongueLeft = Math.max(lowest, Math.min(tongueLeft, naturalLeft));
  const pillLeft = mergeLeft ? tongueLeft : naturalLeft;
  const mergeRight = tongueRight + between > right - MIN_STRAIGHT;
  if (mergeRight) tongueRight = right;

  const first = mergeLeft ? step(tongueLeft - widthOf(bottom), 0, bottom) : step(naturalLeft - widthOf(PILL_HEIGHT), 0, PILL_HEIGHT);
  const second = mergeLeft ? flat(tongueLeft, bottom) : step(tongueLeft - between, PILL_HEIGHT, bottom);
  const third = mergeRight ? flat(right, bottom) : step(tongueRight, bottom, PILL_HEIGHT);
  const fourth = mergeRight ? step(right, bottom, 0) : step(right, PILL_HEIGHT, 0);
  return {
    steps: [first, second, third, fourth],
    pillLeft,
    pillRight: right,
    tongue: { left: tongueLeft, right: tongueRight, bottom },
  };
}

export function computeShape(input: GeometryInput): StatusShape {
  const right = pillRightEdge(input.windowWidth);
  const naturalLeft = Math.max(WINDOW_PADDING + SHOULDER + CORNER, right - input.pillContentWidth);
  if (!input.present) {
    // Folded into the screen's edge: the idle outline, flattened to nothing.
    const idle = idleShape(right, naturalLeft, input.anchorX);
    return {
      ...idle,
      steps: idle.steps.map((part) => ({ ...part, from: 0, to: 0, shoulder: 0, corner: 0 })) as StatusShape["steps"],
    };
  }
  if (input.mode === "panel") return panelShape(input, right, naturalLeft);
  if (input.mode === "hover" && input.tongueContent.height > 0) return hoverShape(input, right, naturalLeft);
  return idleShape(right, naturalLeft, input.anchorX);
}

const round = (value: number) => (Math.round(value * 100) / 100).toString();

/**
 * One step as path commands: always a curve, a line and a curve, so every
 * contour has the same commands. Down: the shoulder (concave, leaving the
 * edge above), the side, the corner. Up: the corner, the side, the shoulder.
 */
function stepCommands(part: ContourStep): string[] {
  const { x, from, to, shoulder: s, corner: r } = part;
  const point = (px: number, py: number) => `${round(px)} ${round(py)}`;
  if (to >= from) {
    return [
      `C ${point(x + s * KAPPA, from)} ${point(x + s, from + s - s * KAPPA)} ${point(x + s, from + s)}`,
      `L ${point(x + s, to - r)}`,
      `C ${point(x + s, to - r + r * KAPPA)} ${point(x + s + r - r * KAPPA, to)} ${point(x + s + r, to)}`,
    ];
  }
  return [
    `C ${point(x + r * KAPPA, from)} ${point(x + r, from - r + r * KAPPA)} ${point(x + r, from - r)}`,
    `L ${point(x + r, to + s)}`,
    `C ${point(x + r, to + s - s * KAPPA)} ${point(x + r + s - s * KAPPA, to)} ${point(x + r + s, to)}`,
  ];
}

/**
 * The silhouette as an SVG path: from the top edge, along the lower contour,
 * back along the top edge. Always the same commands (see above).
 */
export function shapePath(shape: StatusShape): string {
  const [first] = shape.steps;
  const parts = [`M ${round(first.x)} 0`];
  shape.steps.forEach((part, index) => {
    if (index > 0) parts.push(`H ${round(part.x)}`);
    parts.push(...stepCommands(part));
  });
  parts.push("Z");
  return parts.join(" ");
}

/**
 * The open panel's body: from its left side to its right side (outside the
 * shoulders, inside the corners' sweep) and down to its bottom. What its
 * shadow has to match, or the shadow draws a smaller card inside the panel.
 */
export function bodyBox(shape: StatusShape): { left: number; right: number; bottom: number } | null {
  if (!shape.tongue) return null;
  const [first, second, , last] = shape.steps;
  // A panel hanging under part of the pill starts at its own step, not the pill's.
  const start = first.to === shape.tongue.bottom ? first : second;
  return { left: start.x + start.shoulder, right: last.x + last.corner, bottom: shape.tongue.bottom };
}

/** What Rust treats as "on" the status area: the pill and the tongue or panel under it. */
export function drawnRects(shape: StatusShape): DrawnRect[] {
  const [first, second, third, last] = shape.steps;
  const pill: DrawnRect = { left: first.x, top: 0, right: last.x + stepWidth(last), bottom: PILL_HEIGHT };
  if (!shape.tongue || shape.tongue.bottom <= PILL_HEIGHT) return [pill];
  return [
    pill,
    { left: second.x, top: PILL_HEIGHT - 1, right: third.x + stepWidth(third), bottom: shape.tongue.bottom },
  ];
}
