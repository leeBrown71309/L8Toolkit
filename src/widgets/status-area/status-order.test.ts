import { describe, expect, test } from "bun:test";

import { dragShifts, reorderShown } from "./status-order";

describe("reorderShown", () => {
  const saved = ["tray", "bluetooth", "network", "sound", "battery", "clock"] as const;

  test("moving a drawn item gives the new order", () => {
    expect(reorderShown([...saved], [...saved], "clock", 0)).toEqual(["clock", "tray", "bluetooth", "network", "sound", "battery"]);
    expect(reorderShown([...saved], [...saved], "tray", 5)).toEqual(["bluetooth", "network", "sound", "battery", "clock", "tray"]);
  });

  test("an item that stays where it is, or is unknown, changes nothing", () => {
    expect(reorderShown([...saved], [...saved], "sound", 3)).toBeNull();
    expect(reorderShown(["tray", "clock"], ["tray", "clock"], "battery", 0)).toBeNull();
  });

  test("the position is kept within the drawn items", () => {
    expect(reorderShown(["tray", "clock"], ["tray", "clock"], "tray", 9)).toEqual(["clock", "tray"]);
  });

  test("saved items that are not drawn keep their own places", () => {
    // No Bluetooth and no battery on this PC: they stay saved where they were.
    const drawn = ["tray", "network", "sound", "clock"] as const;
    expect(reorderShown([...saved], [...drawn], "clock", 0)).toEqual(["clock", "bluetooth", "tray", "network", "battery", "sound"]);
  });
});

describe("dragShifts", () => {
  // Widths 30, 20, 50 and a 4px gap between them.
  const slots = [
    { left: 0, width: 30 },
    { left: 34, width: 20 },
    { left: 58, width: 50 },
  ];

  test("items passed by the dragged one move by its width plus the gap", () => {
    expect(dragShifts(slots, 0, 2)).toEqual([0, -34, -34]);
    expect(dragShifts(slots, 2, 0)).toEqual([54, 54, 0]);
  });

  test("nothing moves when the dragged item stays", () => {
    expect(dragShifts(slots, 1, 1)).toEqual([0, 0, 0]);
  });

  test("a single item has nothing to step aside", () => {
    expect(dragShifts([{ left: 0, width: 30 }], 0, 0)).toEqual([0]);
  });
});
