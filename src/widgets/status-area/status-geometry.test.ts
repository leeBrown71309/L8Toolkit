import { describe, expect, test } from "bun:test";

import {
  computeGeometry,
  drawnRects,
  FILLET,
  PANEL_WIDTH,
  PILL_HEIGHT,
  PILL_MARGIN,
  PILL_RADIUS,
  type GeometryInput,
  type StatusGeometry,
} from "./status-geometry";

/** WINDOW_WIDTH in status_area/geometry.rs. */
const WINDOW_WIDTH = 460;

function input(patch: Partial<GeometryInput>): GeometryInput {
  return {
    windowWidth: WINDOW_WIDTH,
    mode: "hover",
    pillContentWidth: 220,
    anchorX: WINDOW_WIDTH - PILL_MARGIN - 60,
    tongueContent: { width: 120, height: 34 },
    panelHeight: 300,
    ...patch,
  };
}

/** The tongue and its fillets stay under the pill's straight bottom edge. */
function tongueFits(geometry: StatusGeometry): boolean {
  const inset = geometry.pillRadius + geometry.fillet;
  return (
    geometry.tongueLeft >= geometry.pillLeft + inset - 0.001 &&
    geometry.tongueLeft + geometry.tongueWidth <= geometry.pillLeft + geometry.pillWidth - inset + 0.001
  );
}

describe("status area geometry", () => {
  test("the pill hangs from the top right, with its margin", () => {
    const geometry = computeGeometry(input({ mode: "idle" }));
    expect(geometry.pillLeft + geometry.pillWidth).toBe(WINDOW_WIDTH - PILL_MARGIN);
    expect(geometry.pillWidth).toBe(220);
    expect(geometry.tongueHeight).toBe(0);
  });

  test("the tongue centres under the hovered item when it fits", () => {
    const anchorX = WINDOW_WIDTH - PILL_MARGIN - 110;
    const geometry = computeGeometry(input({ anchorX }));
    expect(geometry.tongueLeft + geometry.tongueWidth / 2).toBe(anchorX);
    expect(tongueFits(geometry)).toBe(true);
  });

  test("a tongue near the right edge slides left instead of overflowing", () => {
    const geometry = computeGeometry(input({ anchorX: WINDOW_WIDTH - PILL_MARGIN - 10 }));
    expect(tongueFits(geometry)).toBe(true);
    expect(geometry.pillWidth).toBe(220);
  });

  test("a tongue wider than the pill widens it leftward", () => {
    const geometry = computeGeometry(input({ tongueContent: { width: 300, height: 34 } }));
    expect(geometry.pillWidth).toBe(300 + 2 * (PILL_RADIUS + FILLET));
    expect(geometry.pillLeft + geometry.pillWidth).toBe(WINDOW_WIDTH - PILL_MARGIN);
    expect(tongueFits(geometry)).toBe(true);
  });

  test("every mode keeps the tongue under the pill", () => {
    for (const mode of ["idle", "hover", "panel"] as const) {
      for (const anchorX of [0, 200, 300, 440, 460]) {
        expect(tongueFits(computeGeometry(input({ mode, anchorX })))).toBe(true);
      }
    }
  });

  test("the panel is one shape, at least the panel width", () => {
    const geometry = computeGeometry(input({ mode: "panel" }));
    expect(geometry.pillWidth).toBe(PANEL_WIDTH);
    expect(geometry.tongueLeft).toBe(geometry.pillLeft);
    expect(geometry.tongueWidth).toBe(geometry.pillWidth);
    expect(geometry.pillRadius).toBe(0);
    expect(drawnRects(geometry)).toHaveLength(2);
  });

  test("a folded pill reports only itself", () => {
    const rects = drawnRects(computeGeometry(input({ mode: "idle" })));
    expect(rects).toHaveLength(1);
    expect(rects[0]?.top).toBe(0);
    expect(rects[0]?.bottom).toBe(PILL_HEIGHT);
  });
});
