import { describe, expect, test } from "bun:test";

import { isoWeek, isSameDay, monthGrid } from "./calendar";

describe("calendar", () => {
  test("November 2026 starts on a Sunday: a Monday grid opens with October days", () => {
    const weeks = monthGrid(2026, 10, 1);
    expect(weeks[0]?.[0]?.date.getDate()).toBe(26);
    expect(weeks[0]?.[0]?.inMonth).toBe(false);
    expect(weeks[0]?.[6]?.date.getDate()).toBe(1);
    expect(weeks[0]?.[6]?.inMonth).toBe(true);
    expect(weeks).toHaveLength(6);
    expect(weeks.every((week) => week.length === 7)).toBe(true);
  });

  test("a Sunday grid puts the 1st first", () => {
    const weeks = monthGrid(2026, 10, 0);
    expect(weeks[0]?.[0]?.date.getDate()).toBe(1);
    expect(weeks).toHaveLength(5);
  });

  test("every day of the month appears once", () => {
    for (let month = 0; month < 12; month += 1) {
      const days = monthGrid(2026, month, 1).flat().filter((day) => day.inMonth);
      expect(days).toHaveLength(new Date(2026, month + 1, 0).getDate());
    }
  });

  test("ISO weeks", () => {
    expect(isoWeek(new Date(2026, 10, 30))).toBe(49);
    expect(isoWeek(new Date(2026, 0, 1))).toBe(1);
    expect(isoWeek(new Date(2027, 0, 1))).toBe(53);
  });

  test("same day ignores the time", () => {
    expect(isSameDay(new Date(2026, 10, 30, 1), new Date(2026, 10, 30, 23))).toBe(true);
    expect(isSameDay(new Date(2026, 10, 30), new Date(2026, 11, 30))).toBe(false);
  });
});
