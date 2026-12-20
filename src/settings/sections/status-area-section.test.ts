import { describe, expect, test } from "bun:test";

import { moveItem, orderedItems } from "./status-area-section";

describe("status area items", () => {
  test("shown items keep their order, hidden ones follow", () => {
    const rows = orderedItems(["clock", "battery"]);
    expect(rows.map(({ item }) => item).slice(0, 6)).toEqual(["clock", "battery", "tray", "bluetooth", "network", "sound"]);
    expect(rows.filter(({ shown }) => shown)).toHaveLength(2);
  });

  test("the optional items are offered, off, after the basic ones", () => {
    const rows = orderedItems(["tray", "bluetooth", "network", "sound", "battery", "clock"]);
    const optional = rows.filter(({ shown }) => !shown).map(({ item }) => item);
    expect(optional).toEqual(["nightLight", "airplane", "doNotDisturb", "keyboard", "project", "hotspot", "vpn"]);
  });

  test("moving stays within the shown items", () => {
    expect(moveItem(["tray", "sound", "clock"], "sound", -1)).toEqual(["sound", "tray", "clock"]);
    expect(moveItem(["tray", "sound", "clock"], "clock", 1)).toEqual(["tray", "sound", "clock"]);
    expect(moveItem(["tray", "sound"], "battery", 1)).toEqual(["tray", "sound"]);
  });
});
