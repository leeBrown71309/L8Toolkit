import { describe, expect, test } from "bun:test";

import { moveItem, orderedItems } from "./status-area-section";

describe("status area items", () => {
  test("shown items keep their order, hidden ones follow", () => {
    const rows = orderedItems(["clock", "battery"]);
    expect(rows.map(({ item }) => item)).toEqual(["clock", "battery", "tray", "bluetooth", "network", "sound"]);
    expect(rows.filter(({ shown }) => shown)).toHaveLength(2);
  });

  test("moving stays within the shown items", () => {
    expect(moveItem(["tray", "sound", "clock"], "sound", -1)).toEqual(["sound", "tray", "clock"]);
    expect(moveItem(["tray", "sound", "clock"], "clock", 1)).toEqual(["tray", "sound", "clock"]);
    expect(moveItem(["tray", "sound"], "battery", 1)).toEqual(["tray", "sound"]);
  });
});
