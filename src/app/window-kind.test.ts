import { describe, expect, test } from "bun:test";

import { windowKindForLabel } from "./window-kind";

describe("window kind", () => {
  test("named windows render their own page", () => {
    expect(windowKindForLabel("settings")).toBe("settings");
    expect(windowKindForLabel("dock")).toBe("dock");
    expect(windowKindForLabel("dock-popover")).toBe("dock-popover");
    expect(windowKindForLabel("status-area")).toBe("status-area");
  });

  test("the docks of the other screens render the dock, the popover does not", () => {
    expect(windowKindForLabel("dock-screen-1")).toBe("dock");
    expect(windowKindForLabel("dock-screen-3")).toBe("dock");
    expect(windowKindForLabel("dock-popover")).toBe("dock-popover");
  });

  test("anything else is the notch", () => {
    expect(windowKindForLabel(null)).toBe("notch");
    expect(windowKindForLabel("notch")).toBe("notch");
    expect(windowKindForLabel("dock-other")).toBe("notch");
  });
});
