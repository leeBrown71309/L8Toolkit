import { describe, expect, test } from "bun:test";

import { groupTargetAt, slotShifts, targetIndex, type Slot } from "./reorder";

const SLOTS: Slot[] = [
  { left: 0, width: 40 },
  { left: 44, width: 40 },
  { left: 88, width: 40 },
  { left: 140, width: 40 },
];

describe("targetIndex", () => {
  test("stays put while the icon has not passed a neighbour's centre", () => {
    expect(targetIndex(SLOTS, 1, 64 + 5)).toBe(1);
  });

  test("counts the icons passed, going right and going left", () => {
    expect(targetIndex(SLOTS, 0, 110)).toBe(2);
    expect(targetIndex(SLOTS, 3, 10)).toBe(0);
  });

  test("reaching the last icon's centre swaps with it, and so does reaching the first's", () => {
    // The row clamps the dragged icon so that its centre can only equal the end icons' centres.
    expect(targetIndex(SLOTS, 0, 160)).toBe(3);
    expect(targetIndex(SLOTS, 2, 160)).toBe(3);
    expect(targetIndex(SLOTS, 3, 20)).toBe(0);
    expect(targetIndex(SLOTS, 1, 20)).toBe(0);
  });
});

describe("slotShifts", () => {
  test("icons passed step into their neighbour's slot, going right", () => {
    expect(slotShifts(SLOTS, 0, 2)).toEqual([0, -44, -44, 0]);
  });

  test("and going left", () => {
    expect(slotShifts(SLOTS, 3, 1)).toEqual([0, 44, 52, 0]);
  });

  test("nothing moves when the icon stays", () => {
    expect(slotShifts(SLOTS, 2, 2)).toEqual([0, 0, 0, 0]);
  });
});

describe("groupTargetAt", () => {
  const groupable = [true, true, true, false];

  test("an icon the dragged centre is on top of is the target", () => {
    expect(groupTargetAt(SLOTS, 0, 66, groupable)).toBe(1);
  });

  test("a centre between two icons targets none", () => {
    expect(groupTargetAt(SLOTS, 0, 86, groupable)).toBeNull();
  });

  test("the dragged icon itself and icons that cannot be grouped are never the target", () => {
    expect(groupTargetAt(SLOTS, 1, 64, groupable)).toBeNull();
    expect(groupTargetAt(SLOTS, 0, 160, groupable)).toBeNull();
  });
});
