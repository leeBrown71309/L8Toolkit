import type { DrawnRect } from "../../shared/types";

/**
 * The status area's shape, in CSS px from its window's top left.
 *
 * One silhouette made of a pill hanging from the top edge (concave shoulders
 * join it to the screen, like the notch) and a tongue under it (concave
 * fillets join it to the pill). Hovering an item drops the tongue under it;
 * clicking widens both into one panel. Every value is a registered CSS
 * property, so the browser interpolates them and the clips stay in sync.
 *
 * Constraint kept at both ends of every morph: the tongue and its fillets
 * stay inside the pill's straight bottom edge. It is linear in the values,
 * so it also holds all along a transition that moves them with one easing.
 */
export interface StatusGeometry {
  pillLeft: number;
  pillWidth: number;
  /** Bottom corners of the pill (0 once it is one with the panel). */
  pillRadius: number;
  tongueLeft: number;
  tongueWidth: number;
  /** 0: no tongue. */
  tongueHeight: number;
  tongueRadius: number;
  fillet: number;
}

export type StatusMode = "idle" | "hover" | "panel";

/** Must match IDLE_NOTCH_HEIGHT in notch.rs: the two read as one family. */
export const PILL_HEIGHT = 30;
/** Space between the pill and the screen's right edge. */
export const PILL_MARGIN = 12;
export const PILL_RADIUS = 12;
export const SHOULDER = 8;
export const FILLET = 8;
export const TONGUE_RADIUS = 12;
export const PANEL_WIDTH = 340;
export const PANEL_RADIUS = 24;
/** Nothing is drawn closer than this to the window's left edge. */
const WINDOW_PADDING = 8;
/** Width of the folded tongue, so it grows out of the item, not from nothing. */
const FOLDED_TONGUE_WIDTH = 28;

export interface GeometryInput {
  windowWidth: number;
  mode: StatusMode;
  /** Width the pill's items need. */
  pillContentWidth: number;
  /** Horizontal centre of the hovered (or last hovered) item. */
  anchorX: number;
  /** Size of the tongue's content (hover). */
  tongueContent: { width: number; height: number };
  /** Height of the panel's content, under the pill. */
  panelHeight: number;
}

/** The open panel: at least PANEL_WIDTH, wider if the pill's items need it. */
export function panelWidth(windowWidth: number, pillContentWidth: number): number {
  const right = windowWidth - PILL_MARGIN;
  return Math.min(right - WINDOW_PADDING, Math.max(PANEL_WIDTH, pillContentWidth));
}

export function computeGeometry(input: GeometryInput): StatusGeometry {
  const right = input.windowWidth - PILL_MARGIN;
  const naturalLeft = right - input.pillContentWidth;

  if (input.mode === "panel") {
    const width = panelWidth(input.windowWidth, input.pillContentWidth);
    const left = right - width;
    return {
      pillLeft: left,
      pillWidth: width,
      pillRadius: 0,
      tongueLeft: left,
      tongueWidth: width,
      tongueHeight: Math.max(0, input.panelHeight),
      tongueRadius: PANEL_RADIUS,
      fillet: 0,
    };
  }

  if (input.mode === "idle") {
    const inset = PILL_RADIUS + FILLET;
    const half = FOLDED_TONGUE_WIDTH / 2;
    const centre = clamp(input.anchorX, naturalLeft + inset + half, right - inset - half);
    return {
      pillLeft: naturalLeft,
      pillWidth: input.pillContentWidth,
      pillRadius: PILL_RADIUS,
      tongueLeft: centre - half,
      tongueWidth: FOLDED_TONGUE_WIDTH,
      tongueHeight: 0,
      tongueRadius: TONGUE_RADIUS,
      fillet: 0,
    };
  }

  // Hover: the tongue sits under the item, as long as it fits under the
  // pill's straight edge; a tongue wider than that widens the pill leftward
  // (the items stay where they are, anchored on the right).
  const inset = PILL_RADIUS + FILLET;
  const width = Math.max(FOLDED_TONGUE_WIDTH, input.tongueContent.width);
  const latestRight = right - inset;
  let tongueLeft = Math.min(input.anchorX - width / 2, latestRight - width);
  let pillLeft = naturalLeft;
  if (tongueLeft < pillLeft + inset) {
    pillLeft = Math.max(WINDOW_PADDING, tongueLeft - inset);
    tongueLeft = Math.max(tongueLeft, pillLeft + inset);
  }
  return {
    pillLeft,
    pillWidth: right - pillLeft,
    pillRadius: PILL_RADIUS,
    tongueLeft,
    tongueWidth: Math.min(width, latestRight - tongueLeft),
    tongueHeight: input.tongueContent.height,
    tongueRadius: TONGUE_RADIUS,
    fillet: FILLET,
  };
}

/** What Rust treats as "on" the status area: the pill with its shoulders, and the tongue. */
export function drawnRects(geometry: StatusGeometry): DrawnRect[] {
  const pill: DrawnRect = {
    left: geometry.pillLeft - SHOULDER,
    top: 0,
    right: geometry.pillLeft + geometry.pillWidth + SHOULDER,
    bottom: PILL_HEIGHT,
  };
  if (geometry.tongueHeight <= 0) return [pill];
  return [
    pill,
    {
      left: geometry.tongueLeft - geometry.fillet,
      top: PILL_HEIGHT - 1,
      right: geometry.tongueLeft + geometry.tongueWidth + geometry.fillet,
      bottom: PILL_HEIGHT + geometry.tongueHeight,
    },
  ];
}

/** The geometry as the CSS custom properties the shape layers read. */
export function geometryStyle(geometry: StatusGeometry): Record<string, string> {
  return {
    "--pill-l": `${geometry.pillLeft}px`,
    "--pill-w": `${geometry.pillWidth}px`,
    "--pill-r": `${geometry.pillRadius}px`,
    "--tongue-l": `${geometry.tongueLeft}px`,
    "--tongue-w": `${geometry.tongueWidth}px`,
    "--tongue-h": `${geometry.tongueHeight}px`,
    "--tongue-r": `${geometry.tongueRadius}px`,
    "--fillet": `${geometry.fillet}px`,
  };
}

function clamp(value: number, min: number, max: number): number {
  if (min > max) return (min + max) / 2;
  return Math.min(max, Math.max(min, value));
}
