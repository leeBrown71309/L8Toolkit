import { describe, expect, test } from "bun:test";

import { choicesFor, choose, imageSlots, isSameWidget, slotAt, widgetIn, widgetSlots } from "./start-slots";

describe("the Start panel's places", () => {
  const [clockSlot, calendarSlot] = widgetSlots("battery");

  test("only what is drawn for the place's cells is offered", () => {
    const wide = choicesFor(clockSlot!);
    expect(wide.some(({ kind }) => kind === "weather")).toBe(true);
    expect(wide.some(({ kind }) => kind === "group" || kind === "apps")).toBe(false);
    expect(choicesFor(calendarSlot!).every(({ size }) => size === "large")).toBe(true);
    expect(choicesFor({ cells: [9, 9], widget: clockSlot!.widget })).toEqual([]);
  });

  test("a choice stands in its place, the default otherwise", () => {
    const chosen = [{ slot: "left-top", kind: "weather" as const, design: "" }];
    expect(widgetIn(clockSlot!, chosen)?.kind).toBe("weather");
    expect(widgetIn(calendarSlot!, chosen)?.kind).toBe("calendar");
  });

  test("a choice that no longer fits is ignored", () => {
    const chosen = [{ slot: "left-top", kind: "clock" as const, design: "no-such-design" }];
    expect(widgetIn(clockSlot!, chosen)).toEqual(clockSlot!.widget);
  });

  test("choosing the default again takes the place out of the settings", () => {
    const weather = { kind: "weather" as const, design: "", size: "medium" as const };
    const once = choose([], clockSlot!, weather);
    expect(once).toEqual([{ slot: "left-top", kind: "weather", design: "" }]);
    expect(choose(once, clockSlot!, clockSlot!.widget)).toEqual([]);
  });

  test("an empty design is the kind's first", () => {
    expect(isSameWidget({ kind: "clock", design: "" }, { kind: "clock", design: "digits" })).toBe(true);
    expect(isSameWidget({ kind: "clock", design: "" }, { kind: "clock", design: "poster" })).toBe(false);
  });

  test("the panel's own cards go back to their place only, first in its list", () => {
    const apps = widgetSlots("battery").find(({ id }) => id === "middle-main")!;
    expect(choicesFor(apps)[0]?.kind).toBe("apps");
    expect(widgetIn(clockSlot!, [{ slot: "left-top", kind: "apps", design: "" }])).toEqual(clockSlot!.widget);
  });

  test("a place can be emptied, and filled again", () => {
    const emptied = choose([], clockSlot!, null);
    expect(widgetIn(clockSlot!, emptied)).toBeNull();
    expect(widgetIn(clockSlot!, choose(emptied, clockSlot!, clockSlot!.widget))).toEqual(clockSlot!.widget);
  });

  test("a cell finds the place covering it", () => {
    const slots = widgetSlots("battery");
    expect(slotAt(slots, { column: 2, row: 4 })?.id).toBe("left-main");
    expect(slotAt(imageSlots(), { column: 7, row: 3 })).toBeUndefined();
  });

  test("every place has a name of its own", () => {
    const ids = [...widgetSlots("storage"), ...imageSlots()].map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
