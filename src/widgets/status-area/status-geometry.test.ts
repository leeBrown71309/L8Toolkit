import { describe, expect, test } from "bun:test";

import {
  bodyBox,
  computeShape,
  drawnRects,
  PANEL_MAX_WIDTH,
  PANEL_WIDTH,
  PILL_HEIGHT,
  pillRightEdge,
  shapePath,
  stepWidth,
  type GeometryInput,
  type StatusShape,
} from "./status-geometry";

/** WINDOW_WIDTH in status_area/geometry.rs. */
const WINDOW_WIDTH = 520;
const RIGHT = pillRightEdge(WINDOW_WIDTH);

function input(patch: Partial<GeometryInput>): GeometryInput {
  return {
    windowWidth: WINDOW_WIDTH,
    mode: "hover",
    present: true,
    pillContentWidth: 200,
    anchorX: RIGHT - 100,
    tongueContent: { width: 120, height: 30 },
    panelHeight: 300,
    ...patch,
  };
}

/** The contour runs left to right: no step starts before the previous one ends. */
function isOrdered(shape: StatusShape): boolean {
  return shape.steps.every((part, index) => {
    const previous = shape.steps[index - 1];
    return stepWidth(part) >= 0 && (!previous || part.x >= previous.x + stepWidth(previous) - 0.001);
  });
}

/** Each step starts at the depth the previous one ended at. */
function isContinuous(shape: StatusShape): boolean {
  return shape.steps.every((part, index) => {
    const previous = shape.steps[index - 1];
    return previous ? previous.to === part.from : part.from === 0;
  }) && shape.steps[3].to === 0;
}

describe("status area shape", () => {
  test("at rest, a pill hangs from the top right", () => {
    const shape = computeShape(input({ mode: "idle" }));
    expect(shape.pillRight).toBe(RIGHT);
    expect(shape.pillRight - shape.pillLeft).toBe(200);
    expect(shape.tongue).toBeNull();
    expect(isOrdered(shape) && isContinuous(shape)).toBe(true);
  });

  test("the tongue hangs under the hovered item, with its own curves", () => {
    const anchorX = RIGHT - 100;
    const shape = computeShape(input({ anchorX }));
    expect(shape.tongue).not.toBeNull();
    expect(((shape.tongue?.left ?? 0) + (shape.tongue?.right ?? 0)) / 2).toBe(anchorX);
    expect(shape.tongue?.bottom).toBe(PILL_HEIGHT + 30);
    expect(shape.steps[1].to).toBe(PILL_HEIGHT + 30);
    expect(isOrdered(shape) && isContinuous(shape)).toBe(true);
  });

  test("a tongue under an end item slides inward and stays a small notch when it fits", () => {
    const shape = computeShape(input({ anchorX: RIGHT - 190, tongueContent: { width: 120, height: 30 } }));
    expect(shape.pillLeft).toBe(RIGHT - 200);
    expect(shape.steps[1].to).toBe(PILL_HEIGHT + 30);
    expect(shape.steps[0].to).toBe(PILL_HEIGHT);
    expect(stepWidth(shape.steps[1])).toBeGreaterThan(0);
    expect(isOrdered(shape) && isContinuous(shape)).toBe(true);
  });

  test("a tongue too wide for a notch of its own makes the pill's end pour straight into it", () => {
    const left = computeShape(input({ anchorX: RIGHT - 200, tongueContent: { width: 180, height: 30 } }));
    expect(left.steps[0].to).toBe(PILL_HEIGHT + 30);
    expect(stepWidth(left.steps[1])).toBe(0);
    expect(left.pillLeft).toBe(left.tongue?.left);
    expect(isOrdered(left) && isContinuous(left)).toBe(true);

    const right = computeShape(input({ anchorX: RIGHT - 20, tongueContent: { width: 180, height: 30 } }));
    expect(right.tongue?.right).toBe(RIGHT);
    expect(right.steps[3].from).toBe(PILL_HEIGHT + 30);
    expect(isOrdered(right) && isContinuous(right)).toBe(true);
  });

  test("a tongue wider than the pill flares out from it, leaving no empty pill", () => {
    const shape = computeShape(input({ tongueContent: { width: 300, height: 30 } }));
    expect(shape.pillLeft).toBe(shape.tongue?.left);
    expect(isOrdered(shape) && isContinuous(shape)).toBe(true);
  });

  test("every pointer position keeps the contour well formed", () => {
    for (const mode of ["idle", "hover", "panel"] as const) {
      for (const anchorX of [0, 120, 260, 330, 400, 460]) {
        for (const width of [40, 120, 260, 420]) {
          const shape = computeShape(input({ mode, anchorX, tongueContent: { width, height: 30 } }));
          expect(isOrdered(shape)).toBe(true);
          expect(isContinuous(shape)).toBe(true);
          expect(shape.steps[0].x).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  test("the panel is one body, at least the panel width", () => {
    const shape = computeShape(input({ mode: "panel" }));
    expect(shape.pillRight - shape.pillLeft).toBe(PANEL_WIDTH);
    expect(shape.tongue).toEqual({ left: shape.pillLeft, right: RIGHT, bottom: PILL_HEIGHT + 300 });
    expect(drawnRects(shape)).toHaveLength(2);
  });

  test("a wide pill opens into a panel exactly as wide, with no empty strip before its items", () => {
    const shape = computeShape(input({ mode: "panel", pillContentWidth: 300 }));
    expect(shape.pillRight - shape.pillLeft).toBe(300);
  });

  test("a pill with many items keeps its height where the capped panel does not reach", () => {
    const windowWidth = 900;
    const right = pillRightEdge(windowWidth);
    const shape = computeShape(input({ windowWidth, mode: "panel", pillContentWidth: 600 }));
    expect(shape.pillRight - shape.pillLeft).toBe(600);
    expect(shape.tongue).toEqual({ left: right - PANEL_MAX_WIDTH, right, bottom: PILL_HEIGHT + 300 });
    expect(shape.steps[0].to).toBe(PILL_HEIGHT);
    expect(shape.steps[1].to).toBe(PILL_HEIGHT + 300);
    expect(isOrdered(shape) && isContinuous(shape)).toBe(true);
    const [pill, panel] = drawnRects(shape);
    expect(pill?.left).toBeLessThan(panel?.left ?? 0);
    expect(bodyBox(shape)?.left).toBeGreaterThan(shape.pillLeft);
  });

  test("the panel's shadow box is its outer body, not the content inside it", () => {
    const shape = computeShape(input({ mode: "panel" }));
    const box = bodyBox(shape);
    expect(box).not.toBeNull();
    expect(box?.left).toBeLessThan(shape.pillLeft);
    expect(box?.right).toBeGreaterThan(shape.pillRight);
    expect(box?.bottom).toBe(shape.tongue?.bottom);
    expect(bodyBox(computeShape(input({ mode: "idle" })))).toBeNull();
  });

  test("folded away, the outline lies flat on the top edge", () => {
    const shape = computeShape(input({ present: false }));
    expect(shape.steps.every((part) => part.from === 0 && part.to === 0)).toBe(true);
  });

  test("every path has the same commands, so the browser can morph between them", () => {
    const commands = (path: string) => path.replace(/[-\d.]+/g, "").replace(/\s+/g, " ");
    const shapes = [
      computeShape(input({ mode: "idle" })),
      computeShape(input({})),
      computeShape(input({ mode: "panel" })),
      computeShape(input({ present: false })),
    ];
    const reference = commands(shapePath(shapes[0] as StatusShape));
    for (const shape of shapes) expect(commands(shapePath(shape))).toBe(reference);
  });
});
