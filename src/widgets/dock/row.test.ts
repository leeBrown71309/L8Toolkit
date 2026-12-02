import { describe, expect, test } from "bun:test";

import type { DockApp } from "../../shared/types";
import { buildRow, buildStackRow, groupKey, isGroupKey, moveRowItem, moveStackItem } from "./row";

function app(id: string, pinned: boolean, group: string | null = null): DockApp {
  return { id, executable: id, name: id, windows: [], active: false, pinned, group };
}

const keys = (items: { key: string }[]) => items.map((item) => item.key);

describe("buildRow", () => {
  test("a group is one item, where its first app stands, holding all its apps", () => {
    const row = buildRow([app("a", true), app("b", true, "g1"), app("c", true), app("d", true, "g1"), app("x", false)]);
    expect(keys(row)).toEqual(["a", "group:g1", "c", "x"]);
    expect(row[1]?.apps.map((member) => member.id)).toEqual(["b", "d"]);
    expect(row[1]?.pinned).toBe(true);
    expect(row[1]?.group).toBe("g1");
  });

  test("apps without a group stay single", () => {
    const row = buildRow([app("a", true), app("x", false)]);
    expect(row.map((item) => [item.key, item.pinned, item.group])).toEqual([
      ["a", true, null],
      ["x", false, null],
    ]);
  });
});

describe("buildStackRow and moveStackItem", () => {
  const stacks = [
    { path: "a", name: "A" },
    { path: "b", name: "B", group: "s1" },
    { path: "c", name: "C" },
    { path: "d", name: "D", group: "s1" },
  ];

  test("a group of stacks is one item, where its first folder stands", () => {
    const row = buildStackRow(stacks);
    expect(keys(row)).toEqual(["stack:a", "stackgroup:s1", "stack:c"]);
    expect(row[1]?.stacks.map((stack) => stack.path)).toEqual(["b", "d"]);
  });

  test("moving an item gives the new order of keys, or null when it stays", () => {
    const row = buildStackRow(stacks);
    expect(moveStackItem(row, "stack:a", 2)).toEqual(["stackgroup:s1", "stack:c", "stack:a"]);
    expect(moveStackItem(row, "stack:c", 2)).toBeNull();
    expect(moveStackItem(row, "stack:zzz", 0)).toBeNull();
  });
});

describe("group keys", () => {
  test("a group's key is told from an app id", () => {
    expect(groupKey("g1")).toBe("group:g1");
    expect(isGroupKey("group:g1")).toBe(true);
    expect(isGroupKey("c:\\apps\\a.exe")).toBe(false);
  });
});

describe("moveRowItem", () => {
  const row = buildRow([app("a", true), app("b", true), app("c", true, "g1"), app("d", true, "g1"), app("x", false), app("y", false)]);

  test("a pinned app moves among the pinned items, a group counting as one", () => {
    const move = moveRowItem(row, "a", 2);
    expect(keys(move?.items ?? [])).toEqual(["b", "group:g1", "a", "x", "y"]);
    expect(move?.pinnedCount).toBe(3);
  });

  test("a group moves as one item", () => {
    const move = moveRowItem(row, "group:g1", 0);
    expect(keys(move?.items ?? [])).toEqual(["group:g1", "a", "b", "x", "y"]);
  });

  test("dropped past the pinned items, a pinned one stays the last of them", () => {
    const move = moveRowItem(row, "a", 9);
    expect(keys(move?.items ?? [])).toEqual(["b", "group:g1", "a", "x", "y"]);
  });

  test("another app dropped among the pinned items becomes pinned there", () => {
    const move = moveRowItem(row, "y", 1);
    expect(keys(move?.items ?? [])).toEqual(["a", "y", "b", "group:g1", "x"]);
    expect(move?.items[1]?.pinned).toBe(true);
    expect(move?.pinnedCount).toBe(4);
  });

  test("another app dropped among the others, or an unknown one, changes nothing", () => {
    expect(moveRowItem(row, "y", 4)).toBeNull();
    expect(moveRowItem(row, "zzz", 0)).toBeNull();
  });

  test("dropping a pinned item where it is changes nothing", () => {
    expect(moveRowItem(row, "b", 1)).toBeNull();
  });
});
