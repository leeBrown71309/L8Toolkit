import type { DrawnRect } from "../../shared/types";

/**
 * The status area's silhouette, in CSS px from its window's top left.
 *
 * It hangs from the top edge of the screen. Its lower contour is a step
 * function of x — the pill's depth, deeper under the tongue (hover) or the
 * panel — and every step is a smooth S-curve (horizontal at both ends), so
 * the body reads as one poured liquid shape rather than boxes with fillets.
 * When the tongue reaches an end of the pill, that end flares straight down
 * into it.
 *
 * The contour always has the same four steps (pill left, tongue left, tongue
 * right, pill right; unused ones are flat): the path keeps one structure, so
 * the browser interpolates it (CSS transitions on `d` and `clip-path`).
 */
export type StatusMode = "idle" | "hover" | "panel";

/** One step of the contour: an S-curve from depth `from` to depth `to`. */
export interface ContourStep {
  x: number;
  width: number;
  from: number;
  to: number;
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
/** Space between the pill's right flare and the screen's right edge. */
export const PILL_MARGIN = 10;
export const PANEL_WIDTH = 340;
/** S-curves span this share of their height, and never more than the cap. */
const CURVE_RATIO = 0.9;
const CURVE_MAX_WIDTH = 24;
/** Under this much straight edge between two curves, they merge into one. */
const MIN_STRAIGHT = 10;
/** Nothing is drawn closer than this to the window's left edge. */
const WINDOW_PADDING = 8;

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

export function curveWidth(height: number): number {
  return Math.min(CURVE_MAX_WIDTH, Math.abs(height) * CURVE_RATIO);
}

function step(x: number, from: number, to: number): ContourStep {
  return { x, width: curveWidth(to - from), from, to };
}

function flat(x: number, depth: number): ContourStep {
  return { x, width: 0, from: depth, to: depth };
}

/** Right end of the pill's straight part: the right flare and the margin are outside it. */
export function pillRightEdge(windowWidth: number): number {
  return windowWidth - PILL_MARGIN - curveWidth(PILL_HEIGHT);
}

/** The open panel: at least PANEL_WIDTH, wider if the pill's items need it. */
export function panelWidth(windowWidth: number, pillContentWidth: number): number {
  const right = pillRightEdge(windowWidth);
  return Math.min(right - WINDOW_PADDING - CURVE_MAX_WIDTH, Math.max(PANEL_WIDTH, pillContentWidth));
}

function idleShape(right: number, left: number, anchorX: number): StatusShape {
  const anchor = Math.min(right, Math.max(left, anchorX));
  return {
    steps: [step(left - curveWidth(PILL_HEIGHT), 0, PILL_HEIGHT), flat(anchor, PILL_HEIGHT), flat(anchor, PILL_HEIGHT), step(right, PILL_HEIGHT, 0)],
    pillLeft: left,
    pillRight: right,
    tongue: null,
  };
}

function panelShape(input: GeometryInput, right: number): StatusShape {
  const left = right - panelWidth(input.windowWidth, input.pillContentWidth);
  const bottom = PILL_HEIGHT + Math.max(0, input.panelHeight);
  return {
    steps: [step(left - curveWidth(bottom), 0, bottom), flat(left, bottom), flat(right, bottom), step(right, bottom, 0)],
    pillLeft: left,
    pillRight: right,
    tongue: { left, right, bottom },
  };
}

function hoverShape(input: GeometryInput, right: number, naturalLeft: number): StatusShape {
  const tongueHeight = Math.max(0, input.tongueContent.height);
  const bottom = PILL_HEIGHT + tongueHeight;
  const width = Math.min(input.tongueContent.width, right - WINDOW_PADDING - CURVE_MAX_WIDTH);
  const between = curveWidth(tongueHeight);
  // Centred under the item, but never past the pill's right end nor the window's left.
  const lowest = WINDOW_PADDING + curveWidth(bottom);
  let tongueLeft = Math.max(lowest, Math.min(input.anchorX - width / 2, right - width));
  let tongueRight = tongueLeft + width;

  // Left: room for the pill's flare, a straight bit and the tongue's own
  // curve? Otherwise the pill's end pours straight down into the tongue.
  const mergeLeft = tongueLeft - between < naturalLeft + MIN_STRAIGHT;
  if (mergeLeft) tongueLeft = Math.max(lowest, Math.min(tongueLeft, naturalLeft));
  const pillLeft = mergeLeft ? tongueLeft : naturalLeft;
  const mergeRight = tongueRight + between > right - MIN_STRAIGHT;
  if (mergeRight) tongueRight = right;

  const first = mergeLeft ? step(tongueLeft - curveWidth(bottom), 0, bottom) : step(naturalLeft - curveWidth(PILL_HEIGHT), 0, PILL_HEIGHT);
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
  const naturalLeft = Math.max(WINDOW_PADDING + CURVE_MAX_WIDTH, right - input.pillContentWidth);
  if (!input.present) {
    // Folded into the screen's edge: the idle outline, flattened to nothing.
    const idle = idleShape(right, naturalLeft, input.anchorX);
    return {
      ...idle,
      steps: idle.steps.map((part) => ({ ...part, from: 0, to: 0 })) as StatusShape["steps"],
    };
  }
  if (input.mode === "panel") return panelShape(input, right);
  if (input.mode === "hover" && input.tongueContent.height > 0) return hoverShape(input, right, naturalLeft);
  return idleShape(right, naturalLeft, input.anchorX);
}

const round = (value: number) => (Math.round(value * 100) / 100).toString();

/**
 * The silhouette as an SVG path: from the top edge, along the lower contour,
 * back along the top edge. Always the same commands (see above).
 */
export function shapePath(shape: StatusShape): string {
  const [first] = shape.steps;
  const parts = [`M ${round(first.x)} 0`];
  shape.steps.forEach((part, index) => {
    if (index > 0) parts.push(`H ${round(part.x)}`);
    const middle = part.x + part.width / 2;
    parts.push(
      `C ${round(middle)} ${round(part.from)} ${round(middle)} ${round(part.to)} ${round(part.x + part.width)} ${round(part.to)}`,
    );
  });
  parts.push("Z");
  return parts.join(" ");
}

/** What Rust treats as "on" the status area: the pill and the tongue or panel under it. */
export function drawnRects(shape: StatusShape): DrawnRect[] {
  const [first, , , last] = shape.steps;
  const pill: DrawnRect = { left: first.x, top: 0, right: last.x + last.width, bottom: PILL_HEIGHT };
  if (!shape.tongue || shape.tongue.bottom <= PILL_HEIGHT) return [pill];
  const [, second, third] = shape.steps;
  return [
    pill,
    {
      left: shape.tongue.left === shape.pillLeft ? first.x : second.x,
      top: PILL_HEIGHT - 1,
      right: third.x + third.width,
      bottom: shape.tongue.bottom,
    },
  ];
}
