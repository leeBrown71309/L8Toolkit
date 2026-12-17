import { describe, expect, test } from "bun:test";

import { cardPose, createWheelSteps, stepSpring, type Spring } from "./carousel-motion";

describe("cardPose", () => {
  test("the card in front is full size, centred and not dimmed", () => {
    expect(cardPose(0)).toEqual({ x: 0, scale: 1, shade: 0, opacity: 1, layer: 100 });
  });

  test("cards get smaller, dimmer and lower in the pile with the distance", () => {
    const poses = [0, 1, 2, 3].map(cardPose);
    for (let index = 1; index < poses.length; index += 1) {
      expect(poses[index].x).toBeGreaterThan(poses[index - 1].x);
      expect(poses[index].scale).toBeLessThan(poses[index - 1].scale);
      expect(poses[index].shade).toBeGreaterThan(poses[index - 1].shade);
      expect(poses[index].layer).toBeLessThan(poses[index - 1].layer);
    }
  });

  test("both sides mirror each other", () => {
    expect(cardPose(-2)).toEqual({ ...cardPose(2), x: -cardPose(2).x });
  });

  test("three cards show on each side, the others are invisible", () => {
    expect(cardPose(3).opacity).toBe(1);
    expect(cardPose(4).opacity).toBe(0);
    expect(cardPose(12).opacity).toBe(0);
  });
});

describe("stepSpring", () => {
  const run = (start: Spring, target: number, frames: number) => {
    const values: number[] = [];
    let spring = start;
    for (let frame = 0; frame < frames; frame += 1) {
      spring = stepSpring(spring, target, 1 / 60);
      values.push(spring.value);
    }
    return { spring, values };
  };

  test("reaches the target and stops there, without passing it", () => {
    const { spring, values } = run({ value: 0, velocity: 0 }, 3, 90);
    expect(spring).toEqual({ value: 3, velocity: 0 });
    expect(Math.max(...values)).toBeLessThanOrEqual(3);
  });

  test("a long frame does not throw the card away", () => {
    const { value } = stepSpring({ value: 0, velocity: 0 }, 1, 2);
    expect(value).toBeCloseTo(1, 5);
  });
});

describe("createWheelSteps", () => {
  test("one mouse notch is one card, whatever its size", () => {
    const steps = createWheelSteps();
    expect(steps(120, 0)).toBe(1);
    expect(steps(120, 100)).toBe(1);
    expect(steps(-80, 200)).toBe(-1);
  });

  test("small touchpad moves add up", () => {
    const steps = createWheelSteps();
    expect([20, 20, 20].map((delta, index) => steps(delta, index * 16))).toEqual([0, 0, 1]);
  });

  test("a hard flick is slowed down", () => {
    const steps = createWheelSteps();
    const taken = [0, 10, 20, 30].reduce((sum, at) => sum + steps(200, at), 0);
    expect(taken).toBe(1);
  });

  test("a pause or a change of direction drops what was left", () => {
    const steps = createWheelSteps();
    steps(50, 0);
    expect(steps(50, 1000)).toBe(0);
    expect(steps(-50, 1010)).toBe(0);
  });
});
