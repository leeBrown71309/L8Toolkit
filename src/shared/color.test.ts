import { describe, expect, test } from "bun:test";

import { isLightColor, luminance, normalizeHex, PALETTES, surfaceTokens } from "./color";

describe("normalizeHex", () => {
  test("reads a color with or without the hash, in any case", () => {
    expect(normalizeHex("#7A1F3D")).toBe("#7a1f3d");
    expect(normalizeHex(" 7a1f3d ")).toBe("#7a1f3d");
  });

  test("refuses what is not a six digit color", () => {
    for (const text of ["", "#fff", "#12345", "#1234567", "#gggggg", "red"]) {
      expect(normalizeHex(text)).toBeNull();
    }
  });
});

describe("luminance", () => {
  test("is 0 for black and 1 for white", () => {
    expect(luminance("#000000")).toBeCloseTo(0, 5);
    expect(luminance("#ffffff")).toBeCloseTo(1, 5);
  });

  test("tells light bodies from dark ones", () => {
    expect(isLightColor("#4a1424")).toBe(false);
    expect(isLightColor("#efe6d6")).toBe(true);
  });
});

describe("surfaceTokens", () => {
  test("a dark color lifts its layers toward white and keeps light text", () => {
    const tokens = surfaceTokens("#4a1424");
    expect(tokens["--ink-1"]).toBe("#4a1424");
    expect(tokens["--ink-2"]).toContain("white");
    expect(tokens["--bezel-black"]).toBe("#4a1424");
    expect(tokens["--idle-ink"]).toBe("#f3f2ef");
  });

  test("a light color darkens its layers and takes dark text", () => {
    const tokens = surfaceTokens("#efe6d6");
    expect(tokens["--ink-3"]).toContain("black");
    expect(tokens["--idle-ink"]).toBe("#19191c");
  });
});

describe("PALETTES", () => {
  test("each one is a valid body color with a valid accent, and ids are unique", () => {
    for (const palette of PALETTES) {
      expect(normalizeHex(palette.surface)).toBe(palette.surface);
      expect(normalizeHex(palette.accent)).toBe(palette.accent);
    }
    expect(new Set(PALETTES.map((palette) => palette.id)).size).toBe(PALETTES.length);
  });

  test("the accent stands out from its body color", () => {
    for (const palette of PALETTES) {
      const [light, dark] = [luminance(palette.surface), luminance(palette.accent)].sort((a, b) => b - a);
      expect(((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05)).toBeGreaterThan(2.5);
    }
  });
});
