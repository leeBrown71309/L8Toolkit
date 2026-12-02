import { describe, expect, test } from "bun:test";

import type { DockApp } from "../../shared/types";
import { reorderApps, slotShifts, targetIndex, type Slot } from "./reorder";

const SLOTS: Slot[] = [
  { left: 0, width: 40 },
  { left: 44, width: 40 },
  { left: 88, width: 40 },
  { left: 140, width: 40 },
];

function app(id: string, pinned: boolean): DockApp {
  return { id, executable: id, name: id, windows: [], active: false, pinned };
}

const ids = (apps: DockApp[]) => apps.map((entry) => entry.id);

describe("targetIndex", () => {
  test("stays put while the icon has not passed a neighbour's centre", () => {
    expect(targetIndex(SLOTS, 1, 64 + 5)).toBe(1);
  });

  test("counts the icons passed, going right and going left", () => {
    expect(targetIndex(SLOTS, 0, 110)).toBe(2);
    expect(targetIndex(SLOTS, 3, 10)).toBe(0);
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

describe("reorderApps", () => {
  const apps = [app("a", true), app("b", true), app("c", true), app("x", false), app("y", false)];

  test("a pinned app moves among the pinned ones", () => {
    expect(ids(reorderApps(apps, "a", 2))).toEqual(["b", "c", "a", "x", "y"]);
  });

  test("a pinned app dropped past them stays the last pinned one", () => {
    expect(ids(reorderApps(apps, "a", 4))).toEqual(["b", "c", "a", "x", "y"]);
  });

  test("another app dropped among the pinned ones becomes pinned there", () => {
    const next = reorderApps(apps, "y", 1);
    expect(ids(next)).toEqual(["a", "y", "b", "c", "x"]);
    expect(next[1]?.pinned).toBe(true);
  });

  test("another app dropped among the others changes nothing", () => {
    expect(reorderApps(apps, "y", 3)).toBe(apps);
  });

  test("an unknown app changes nothing", () => {
    expect(reorderApps(apps, "zzz", 0)).toBe(apps);
  });
});
