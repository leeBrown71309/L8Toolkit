import { describe, expect, test } from "bun:test";

import type { DesktopWidget, Sky } from "../../../shared/types";
import { formatBytes, formatDegrees, formatDuration, shareOf } from "../formats";
import { arcPlaces } from "./arc";
import { fitTime, fontOf, timeWidthEm, WIDGET_FONTS } from "./fonts";
import { GAP, PITCH } from "./grid";
import { groupLayout, ICON_BOX, newWidget, type GroupDesign } from "./groups";
import { areaPath, curvePath, DOT_COLUMNS, DOT_ROWS, HISTORY_LENGTH, skyDots, trafficCeiling } from "./plot";
import { fitText, lineAt, rowsOf, timedWords, untilNextLine } from "./lyrics";
import { waveformBars, waveformPath } from "./waveform";
import { cellsOf, designOf, KIND_ORDER, partsOf, showsPart, sizeForDesign, WIDGET_KINDS } from "./widget-kinds";
import { yearProgress } from "./year";

describe("designs", () => {
  test("each kind has its own ids, and starts at a size it has", () => {
    for (const kind of KIND_ORDER) {
      const { designs } = WIDGET_KINDS[kind];
      expect(new Set(designs.map(({ id }) => id)).size).toBe(designs.length);
      expect(designs.length).toBeGreaterThanOrEqual(3);
      for (const { sizes, initialSize } of designs) {
        expect(sizes.map(({ size }) => size)).toContain(initialSize);
      }
    }
  });

  test("an unknown design is drawn as the first one", () => {
    const widget = newWidget("clock", "medium", { design: "from-a-later-version" });
    expect(designOf(widget).id).toBe("digits");
  });

  test("a design that went away is drawn as the one that took over", () => {
    for (const [former, current] of Object.entries({ cover: "photo", vinyl: "disc", title: "card" })) {
      expect(designOf(newWidget("music", "medium", { design: former })).id).toBe(current);
    }
  });

  test("a part follows its design until it is switched by hand", () => {
    const poster = newWidget("clock", "huge", { design: "poster" });
    expect(partsOf(poster)).toEqual([
      { part: "date", shown: true },
      { part: "seconds", shown: false },
      { part: "weather", shown: true },
      { part: "gauges", shown: true },
    ]);
    const bare = { ...poster, parts: { date: false, gauges: false, seconds: true } };
    expect(showsPart(bare, "date")).toBe(false);
    expect(showsPart(bare, "gauges")).toBe(false);
    expect(showsPart(bare, "seconds")).toBe(true);
    // No room for them there, whatever was asked.
    expect(showsPart({ ...poster, size: "medium", parts: { gauges: true } }, "gauges")).toBe(false);
  });

  test("lyrics are never translated unless asked", () => {
    for (const { id, initialSize } of WIDGET_KINDS.lyrics.designs) {
      expect(showsPart(newWidget("lyrics", initialSize, { design: id }), "translation")).toBe(false);
    }
  });

  test("a new design keeps the size when it has it", () => {
    const widget: DesktopWidget = newWidget("clock", "medium");
    const design = (id: string) => {
      const found = WIDGET_KINDS.clock.designs.find((candidate) => candidate.id === id);
      if (!found) throw new Error(`No design ${id}`);
      return found;
    };
    expect(sizeForDesign(widget, design("flip"))).toBe("medium");
    const dial = design("dial");
    expect(dial.sizes.map(({ size }) => size)).toContain(sizeForDesign(widget, dial));
  });

  test("a group's icons stay in their card, whatever the design", () => {
    for (const design of WIDGET_KINDS.group.designs) {
      for (const { size, cells } of design.sizes) {
        const { places, more, label = 0 } = groupLayout(size, 40, design.id as GroupDesign);
        for (const place of [...places, more]) {
          if (!place) continue;
          const edge = ICON_BOX * place.scale;
          expect(place.x).toBeGreaterThanOrEqual(0);
          expect(place.y).toBeGreaterThanOrEqual(0);
          expect(place.x + edge + label).toBeLessThanOrEqual(cells[0] * PITCH - GAP);
          expect(place.y + edge).toBeLessThanOrEqual(cells[1] * PITCH - GAP);
        }
      }
    }
    expect(cellsOf({ kind: "group", design: "shelf", size: "medium" })).toEqual([4, 1]);
  });
});

describe("fonts", () => {
  test("the time fits in its box in every font", () => {
    const box = { width: 272, height: 80 };
    for (const font of WIDGET_FONTS) {
      for (const shape of [{ digits: 4, colons: 1 }, { digits: 6, colons: 2 }, { digits: 4, colons: 1, period: true }]) {
        const size = fitTime(font, shape, box);
        expect(size).toBeGreaterThan(20);
        expect(size * timeWidthEm(font, shape)).toBeLessThanOrEqual(box.width);
        expect(size * font.cap).toBeLessThanOrEqual(box.height);
      }
    }
  });

  test("an unknown font is the design's own", () => {
    expect(fontOf("", "stencil").id).toBe("stencil");
    expect(fontOf("from-a-later-version", "poster").id).toBe("poster");
    expect(fontOf("serif", "poster").id).toBe("serif");
  });
});

describe("lyrics", () => {
  const lines = [1000, 4000, 4000, 9000].map((atMs) => ({ atMs, text: "la", words: [] }));

  test("the sung line is the last one that started", () => {
    expect(lineAt(lines, 0)).toBe(-1);
    expect(lineAt(lines, 1000)).toBe(0);
    expect(lineAt(lines, 5000)).toBe(2);
    expect(lineAt(lines, 60_000)).toBe(3);
    expect(lineAt([], 5000)).toBe(-1);
  });

  test("waiting for the next line ends right on it", () => {
    const wait = untilNextLine(lines, 1500) ?? 0;
    expect(lineAt(lines, 1500 + wait - 1)).toBe(0);
    expect(lineAt(lines, 1500 + wait)).toBe(2);
    expect(untilNextLine(lines, 10_000)).toBeNull();
  });

  test("words keep the song's own times", () => {
    const words = [{ atMs: 1000, endMs: 1900, text: "la" }];
    expect(timedWords({ atMs: 1000, text: "la", words }, 2000)).toBe(words);
  });

  test("without them the words follow each other at an even pace", () => {
    const line = { atMs: 1000, text: "one three five", words: [] };
    const words = timedWords(line, 60_000);
    expect(words.map(({ text }) => text).join("")).toBe(line.text);
    expect(words[0]?.atMs).toBe(1000);
    expect(words[1]?.atMs).toBe(words[0]?.endMs ?? 0);
    // A long silence follows: the voice does not slow down to fill it.
    expect(words[2]?.endMs).toBeLessThan(3000);
    // A hurried line is over before the next one.
    expect(timedWords(line, 1500)[2]?.endMs).toBeLessThanOrEqual(1500);
    expect(timedWords({ atMs: 0, text: "", words: [] }, null)).toEqual([]);
  });

  test("a text is wrapped between its words", () => {
    expect(rowsOf("one two three", 13)).toBe(1);
    expect(rowsOf("one two three", 8)).toBe(2);
    expect(rowsOf("one two three", 4)).toBeNull();
  });

  test("a long line is written smaller, never under the limit", () => {
    const font = fontOf("serif");
    const box = { width: 600, height: 168 };
    const limits = { smallest: 15, largest: 84 };
    const short = fitText("Slow down", font, box, limits);
    const long = fitText("word ".repeat(30).trim(), font, box, limits);
    expect(short).toBe(84);
    expect(long).toBeLessThan(short);
    expect(fitText("word ".repeat(900).trim(), font, box, limits)).toBe(15);
  });
});

describe("sound waves", () => {
  test("belong to their track", () => {
    expect(waveformBars("a", 40)).toEqual(waveformBars("a", 40));
    expect(waveformBars("a", 40)).not.toEqual(waveformBars("b", 40));
    for (const bar of waveformBars("a", 200)) {
      expect(bar).toBeGreaterThan(0);
      expect(bar).toBeLessThanOrEqual(1);
    }
  });

  test("stay in their height", () => {
    expect(waveformPath([1, 0.5], 5, 20)).toBe("M2.5 0V20M7.5 5V15");
  });
});

test("an arc is even, and highest in its middle", () => {
  const places = arcPlaces(7, 240, 30);
  expect(places[0]?.x).toBeCloseTo(0);
  expect(places[6]?.x).toBeCloseTo(240);
  expect(places[0]?.y).toBeCloseTo(30);
  expect(places[3]).toEqual({ x: 120, y: 0, tilt: 0 });
  expect(places[0]?.tilt).toBeCloseTo(-(places[6]?.tilt ?? 0));
});

describe("curves", () => {
  test("take the whole width, from the first reading on", () => {
    expect(curvePath([], 100)).toBe("");
    expect(curvePath([50], 100)).toBe("M0 50C50 50 50 50 100 50");
    expect(curvePath([0, 100], 100)).toBe("M0 100C50 100 50 0 100 0");
    expect(areaPath([0, 100], 100)).toEndWith("L100 100L0 100Z");
  });

  test("keep to their box, and forget the oldest readings", () => {
    expect(curvePath([-20, 180], 100)).toBe("M0 100C50 100 50 0 100 0");
    const long = Array.from({ length: HISTORY_LENGTH * 2 }, () => 10);
    expect(curvePath(long, 100).split("C")).toHaveLength(HISTORY_LENGTH);
  });

  test("a quiet network is not blown up", () => {
    expect(trafficCeiling([0, 200], [10])).toBeGreaterThan(100_000);
  });
});

test("every sky has its dots, inside the picture", () => {
  const skies: Sky[] = ["clear", "partlyCloudy", "cloudy", "fog", "drizzle", "rain", "snow", "storm"];
  for (const sky of skies) {
    for (const daylight of [true, false]) {
      const dots = skyDots(sky, daylight);
      expect(dots.length).toBeGreaterThan(20);
      expect(dots.every(({ x, y }) => x < DOT_COLUMNS && y < DOT_ROWS)).toBe(true);
    }
  }
});

describe("year", () => {
  test("starts with every day ahead and ends with none", () => {
    expect(yearProgress(new Date(2026, 0, 1))).toMatchObject({ share: 0, daysLeft: 364, week: 0 });
    expect(yearProgress(new Date(2026, 11, 31))).toMatchObject({ daysLeft: 0, week: 51 });
    expect(yearProgress(new Date(2028, 11, 31)).daysLeft).toBe(0);
  });

  test("is not shifted by the clocks going forward", () => {
    expect(yearProgress(new Date(2026, 6, 1)).daysLeft).toBe(183);
  });
});

describe("numbers", () => {
  // Intl writes narrow or non-breaking spaces, which differ between engines.
  const plain = (text: string) => text.replace(/\s/g, " ");

  test("sizes read as Explorer writes them", () => {
    expect(plain(formatBytes(124 * 1024 ** 3, "en"))).toBe("124 GB");
    expect(plain(formatBytes(1.24 * 1024 ** 4, "en"))).toBe("1.2 TB");
  });

  test("degrees are never minus zero", () => {
    expect(formatDegrees(-0.3)).toBe("0°");
    expect(formatDegrees(-4.6)).toBe("-5°");
  });

  test("a share of nothing is nothing", () => {
    expect(shareOf(5, 0)).toBe(0);
    expect(shareOf(12, 10)).toBe(100);
  });

  test("long durations are told in days", () => {
    expect(plain(formatDuration(45, "en"))).toBe("45 min");
    expect(plain(formatDuration(135, "en"))).toBe("2 hr 15 min");
    expect(plain(formatDuration(3 * 1440 + 130, "en"))).toBe("3 days 2 hr");
  });
});
