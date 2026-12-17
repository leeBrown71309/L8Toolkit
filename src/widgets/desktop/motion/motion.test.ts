import { describe, expect, test } from "bun:test";

import type { DesktopTransition } from "../../../shared/types";
import { createSpring, stepSpring } from "./spring";
import { TRANSITIONS } from "./transitions";

const FRAME = 1 / 60;
const VIEWPORT = { width: 1536, height: 864 };
const BOX = { x: 60, y: 300, w: 308, h: 148 };
const STYLES = Object.keys(TRANSITIONS) as DesktopTransition[];

describe("spring", () => {
  test("reaches its target without passing it, then stops", () => {
    const spring = { ...createSpring(0), target: 100 };
    let frames = 0;
    while (stepSpring(spring, 17, FRAME, 0.05) && frames < 600) {
      expect(spring.value).toBeLessThanOrEqual(100);
      frames += 1;
    }
    expect(spring).toEqual({ value: 100, velocity: 0, target: 100 });
    expect(frames * FRAME).toBeLessThan(1);
  });

  test("turned back on its way, it keeps its speed instead of jumping", () => {
    const spring = { ...createSpring(0), target: 1 };
    for (let frame = 0; frame < 6; frame += 1) stepSpring(spring, 12, FRAME, 0.0008);
    const { value, velocity } = spring;
    spring.target = 0;
    stepSpring(spring, 12, 0.001, 0.0008);
    expect(Math.abs(spring.value - value)).toBeLessThan(0.01);
    expect(Math.sign(velocity)).toBe(1);
  });

  test("a very long frame stays finite and near", () => {
    const spring = { ...createSpring(0), target: 50 };
    stepSpring(spring, 34, 5, 0.05);
    expect(spring.value).toBe(50);
  });
});

describe("transitions", () => {
  test.each(STYLES)("%s ends exactly in place", (style) => {
    const { dx, dy, scale, opacity } = TRANSITIONS[style].pose(BOX, 1, VIEWPORT);
    expect(Math.abs(dx) + Math.abs(dy)).toBe(0);
    expect(scale).toBe(1);
    expect(opacity).toBe(1);
  });

  test("gone, a card is in the notch, past the side, or invisible", () => {
    const notch = TRANSITIONS.notch.pose(BOX, 0, VIEWPORT);
    expect(BOX.x + BOX.w / 2 + notch.dx).toBe(VIEWPORT.width / 2);
    expect(notch.opacity).toBe(0);
    expect(BOX.x + BOX.w + TRANSITIONS.edges.pose(BOX, 0, VIEWPORT).dx).toBeLessThan(0);
    const right = { ...BOX, x: 1200 };
    expect(right.x + TRANSITIONS.edges.pose(right, 0, VIEWPORT).dx).toBeGreaterThan(VIEWPORT.width);
    expect(TRANSITIONS.cascade.pose(BOX, 0, VIEWPORT).opacity).toBe(0);
    expect(TRANSITIONS.fade.pose(BOX, 0, VIEWPORT).opacity).toBe(0);
  });
});
