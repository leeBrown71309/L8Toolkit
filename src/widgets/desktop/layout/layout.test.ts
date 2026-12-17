import { describe, expect, test } from "bun:test";

import type { DesktopItem, GroupItem } from "../../../shared/types";
import { firstLayout, spotForNew } from "./first-layout";
import { boxAt, isFree, measureGrid, nearestFree, placeWidgets, type Placed } from "./grid";
import {
  groupLayout,
  moveItem,
  newWidget,
  openGroupBox,
  overlaps,
  sizeForCount,
  tidyGroups,
  withoutItem,
} from "./groups";
import { cellsOf } from "./widget-kinds";

const LAPTOP = measureGrid(1536, 864);
const apps = (count: number): GroupItem[] =>
  Array.from({ length: count }, (_, index) => ({ name: `App ${index}`, target: `C:\\${index}.lnk` }));

function expectNoOverlap(placed: readonly Placed[]) {
  for (const { id, cells, ...spot } of placed) expect(isFree(LAPTOP, placed, spot, cells, id)).toBe(true);
}

describe("grid", () => {
  test("is centred and leaves the bars their room", () => {
    expect(LAPTOP.columns).toBe(18);
    expect(LAPTOP.rows).toBe(9);
    const last = boxAt(LAPTOP, { column: 17, row: 8 }, [1, 1]);
    expect(Math.abs(LAPTOP.x - (1536 - last.x - last.w))).toBeLessThanOrEqual(1);
    expect(LAPTOP.y).toBeGreaterThanOrEqual(48);
    expect(last.y + last.h).toBeLessThanOrEqual(864 - 72);
  });

  test("a taken spot sends a card to the nearest free one", () => {
    const placed: Placed[] = [{ id: "a", column: 0, row: 0, cells: [4, 2] }];
    const at = boxAt(LAPTOP, { column: 0, row: 0 }, [2, 2]);
    expect(nearestFree(LAPTOP, placed, at, [2, 2])).toEqual({ column: 0, row: 2 });
    expect(nearestFree(LAPTOP, placed, at, [2, 2], "a")).toEqual({ column: 0, row: 0 });
  });

  test("a full desktop has no spot", () => {
    const placed: Placed[] = [{ id: "a", column: 0, row: 0, cells: [LAPTOP.columns, LAPTOP.rows] }];
    expect(nearestFree(LAPTOP, placed, { x: 0, y: 0 }, [1, 1])).toBeNull();
  });

  test("on a smaller screen, cards past the edge come back in, the others stay", () => {
    const small = measureGrid(1024, 700);
    const placed = placeWidgets(small, [
      newWidget("group", "wide", { id: "far", column: 14, row: 0 }),
      newWidget("clock", "medium", { id: "near", column: 0, row: 0 }),
    ]);
    expect(placed.find(({ id }) => id === "near")).toMatchObject({ column: 0, row: 0 });
    const far = placed.find(({ id }) => id === "far");
    expect(far && far.column + 4 <= small.columns).toBe(true);
  });
});

describe("first layout", () => {
  test("fits without overlap, with the pinned apps on the right", () => {
    const pinned = apps(6).map(({ name, target }) => ({ name, path: target }));
    const widgets = firstLayout(LAPTOP, pinned, "Apps");
    expect(widgets.map(({ kind }) => kind)).toEqual(["clock", "calendar", "music", "group"]);
    expect(placeWidgets(LAPTOP, widgets)).toHaveLength(4);
    expectNoOverlap(placeWidgets(LAPTOP, widgets));
    expect(widgets[3]).toMatchObject({ column: LAPTOP.columns - 4, size: "wide" });
  });

  test("a screen too small keeps what fits", () => {
    const tiny = measureGrid(420, 380);
    const widgets = firstLayout(tiny, [], "Apps");
    expect(widgets.length).toBeGreaterThan(0);
    expect(placeWidgets(tiny, widgets)).toHaveLength(widgets.length);
  });

  test("a new widget goes near the middle", () => {
    const spot = spotForNew(LAPTOP, [], { kind: "clock", design: "", size: "medium" });
    expect(spot).toEqual({ column: 7, row: 3 });
  });
});

describe("groups", () => {
  test("too many apps end behind a counter", () => {
    const { places, more } = groupLayout("medium", 7);
    expect(places.filter(Boolean)).toHaveLength(3);
    expect(more?.count).toBe(4);
    expect(groupLayout("medium", 4).more).toBeNull();
  });

  test("the closed tile shows four icons and no counter, one alone in the middle", () => {
    expect(groupLayout("small", 9).more).toBeNull();
    expect(groupLayout("small", 9).places.filter(Boolean)).toHaveLength(4);
    expect(groupLayout("small", 1).places[0]).toMatchObject({ x: 13, y: 13 });
  });

  test("an unfolded group shows everything and stays on the screen", () => {
    expect(groupLayout("open", 23).places.every(Boolean)).toBe(true);
    for (const column of [0, LAPTOP.columns - 1]) {
      for (const row of [0, LAPTOP.rows - 1]) {
        const box = openGroupBox(boxAt(LAPTOP, { column, row }, [1, 1]), 12, { width: 1536, height: 864 }, 58);
        expect(box.x).toBeGreaterThanOrEqual(12);
        expect(box.x + box.w).toBeLessThanOrEqual(1536 - 12);
        expect(box.y).toBeGreaterThanOrEqual(44);
        expect(box.y + box.h).toBeLessThanOrEqual(864 - 58);
      }
    }
  });

  test("cards side by side do not overlap", () => {
    const left = boxAt(LAPTOP, { column: 0, row: 0 }, [1, 1]);
    expect(overlaps(left, boxAt(LAPTOP, { column: 1, row: 0 }, [1, 1]))).toBe(false);
    expect(overlaps(left, left)).toBe(true);
  });

  test("the size follows the number of apps", () => {
    expect([1, 4, 5, 10, 11].map(sizeForCount)).toEqual(["medium", "medium", "wide", "wide", "large"]);
  });

  test("an emptied group goes away, an app is never twice in a group", () => {
    const [first, second] = apps(2) as [GroupItem, GroupItem];
    const widgets = [
      newWidget("group", "medium", { id: "from", items: [first] }),
      newWidget("group", "medium", { id: "to", items: [first, second] }),
    ];
    const moved = moveItem(widgets, "from", "to", first);
    expect(moved.map(({ id }) => id)).toEqual(["to"]);
    expect(moved[0]?.items).toHaveLength(2);
    expect(withoutItem(widgets, "to", second.target)[1]?.items).toEqual([first]);
  });

  test("tidying groups what is not in a group yet, by kind", () => {
    const items: DesktopItem[] = [
      { name: "App 0", path: "c:\\0.lnk", kind: "app" },
      { name: "App 9", path: "C:\\9.lnk", kind: "app" },
      { name: "Docs", path: "C:\\Docs", kind: "folder" },
    ];
    const before = [newWidget("group", "medium", { items: apps(1) })];
    const after = tidyGroups(LAPTOP, before, items, { app: "Apps", folder: "Folders", file: "Files" });
    expect(after.slice(1).map(({ name, items: held }) => [name, held.length])).toEqual([
      ["Apps", 1],
      ["Folders", 1],
    ]);
    expectNoOverlap(placeWidgets(LAPTOP, after));
    expect(tidyGroups(LAPTOP, after, items, { app: "", folder: "", file: "" })).toHaveLength(3);
  });
});

test("an unknown size falls back to the smallest", () => {
  expect(cellsOf({ kind: "clock", design: "digits", size: "large" })).toEqual([2, 2]);
});
