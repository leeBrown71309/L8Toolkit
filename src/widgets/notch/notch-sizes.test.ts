import { describe, expect, test } from "bun:test";

import { hasCompactHeader, idleNotchWidth, IDLE_NOTCH_WIDTH, OPEN_PANEL_WIDTHS, openPanelWidth } from "./notch-sizes";

/** WINDOW_WIDTH in notch.rs, minus room for the drop shadow on both sides. */
const MAX_OPEN_WIDTH = 760 - 40;

describe("notch sizes", () => {
  test("every open panel fits the notch window with its shadow", () => {
    for (const width of Object.values(OPEN_PANEL_WIDTHS)) expect(width).toBeLessThanOrEqual(MAX_OPEN_WIDTH);
  });

  test("music is narrower than search and folds the header", () => {
    expect(openPanelWidth("music")).toBeLessThan(openPanelWidth("search"));
    expect(hasCompactHeader("music")).toBe(true);
    expect(hasCompactHeader("search")).toBe(false);
  });

  test("the folded notch takes the width of what it shows", () => {
    expect(idleNotchWidth(null)).toBe(IDLE_NOTCH_WIDTH);
    expect(idleNotchWidth("timer")).toBeLessThan(idleNotchWidth("music"));
    expect(idleNotchWidth("screenshot")).toBe(idleNotchWidth("music"));
  });
});
