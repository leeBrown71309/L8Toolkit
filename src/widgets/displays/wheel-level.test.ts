import { describe, expect, test } from "bun:test";

import { createWheelLevel, PERCENTS_PER_NOTCH } from "./wheel-level";

const pixels = (deltaY: number, at = 0) => ({ deltaY, inLines: false, at });

describe("the wheel over a level", () => {
  test("one notch is one step, up when turned away from the user", () => {
    expect(createWheelLevel()(50, pixels(-100))).toBe(50 + PERCENTS_PER_NOTCH);
    expect(createWheelLevel()(50, pixels(100))).toBe(50 - PERCENTS_PER_NOTCH);
    expect(createWheelLevel()(50, { deltaY: 3, inLines: true, at: 0 })).toBe(50 - PERCENTS_PER_NOTCH);
  });

  test("it stops at both ends", () => {
    expect(createWheelLevel()(98, pixels(-100))).toBe(100);
    expect(createWheelLevel()(2, pixels(100))).toBe(0);
  });

  test("a shorter notch still counts", () => {
    expect(createWheelLevel()(50, pixels(-80))).toBe(54);
  });

  test("a touchpad's small moves add up", () => {
    const turn = createWheelLevel();
    let level = 50;
    for (let at = 0; at < 10; at += 1) level = turn(level, pixels(-10, at * 16));
    expect(level).toBe(55);
  });

  test("leftovers are dropped after a pause or when the direction changes", () => {
    const paused = createWheelLevel();
    expect(paused(50, pixels(-19, 0))).toBe(50);
    expect(paused(50, pixels(-19, 1000))).toBe(50);
    const reversed = createWheelLevel();
    expect(reversed(50, pixels(-19, 0))).toBe(50);
    expect(reversed(50, pixels(20, 16))).toBe(49);
  });
});
