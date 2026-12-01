import { describe, expect, test } from "bun:test";

import { clampLevel, levelAt, levelForKey, levelForWheel } from "./level";

describe("volume levels", () => {
  test("the pointer position maps onto the track, clamped", () => {
    expect(levelAt(150, 100, 200)).toBe(0.25);
    expect(levelAt(50, 100, 200)).toBe(0);
    expect(levelAt(400, 100, 200)).toBe(1);
    expect(levelAt(150, 100, 0)).toBe(0);
  });

  test("keys move by Windows' step, pages by ten", () => {
    expect(levelForKey(0.5, "ArrowRight")).toBe(0.52);
    expect(levelForKey(0.01, "ArrowLeft")).toBe(0);
    expect(levelForKey(0.95, "PageUp")).toBe(1);
    expect(levelForKey(0.5, "End")).toBe(1);
    expect(levelForKey(0.5, "a")).toBeNull();
  });

  test("the wheel turns up away from the user", () => {
    expect(levelForWheel(0.5, -100)).toBe(0.52);
    expect(levelForWheel(0.5, 100)).toBe(0.48);
    expect(levelForWheel(0.5, 0)).toBe(0.5);
  });

  test("bad values never escape 0..1", () => {
    expect(clampLevel(Number.NaN)).toBe(0);
    expect(clampLevel(3)).toBe(1);
  });
});
