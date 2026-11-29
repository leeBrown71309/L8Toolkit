import { describe, expect, test } from "bun:test";

import type { WidgetTab } from "../../shared/types";
import { tabForKeyCode, tabNumber } from "./tab-shortcuts";

const ALL: WidgetTab[] = ["search", "music", "timer", "recents", "displays"];
/** The timer turned off: every tab after it moves up one place. */
const WITHOUT_TIMER: WidgetTab[] = ["search", "music", "recents", "displays"];

describe("tabForKeyCode", () => {
  test("reads the physical digit row and the numpad", () => {
    expect(tabForKeyCode("Digit1", ALL)).toBe("search");
    expect(tabForKeyCode("Digit3", ALL)).toBe("timer");
    expect(tabForKeyCode("Numpad5", ALL)).toBe("displays");
  });

  test("follows the order of the tabs shown", () => {
    expect(tabForKeyCode("Digit3", WITHOUT_TIMER)).toBe("recents");
    expect(tabForKeyCode("Digit5", WITHOUT_TIMER)).toBeUndefined();
  });

  test("ignores other keys", () => {
    expect(tabForKeyCode("KeyA", ALL)).toBeUndefined();
    expect(tabForKeyCode("Digit0", ALL)).toBeUndefined();
  });
});

describe("tabNumber", () => {
  test("matches the shortcut digit where the tab stands", () => {
    expect(tabNumber("recents", ALL)).toBe(4);
    expect(tabNumber("recents", WITHOUT_TIMER)).toBe(3);
    expect(tabForKeyCode(`Digit${tabNumber("displays", WITHOUT_TIMER)}`, WITHOUT_TIMER)).toBe("displays");
  });
});
