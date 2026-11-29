import { describe, expect, test } from "bun:test";

import { colorPresetName } from "./color-presets";

describe("color presets", () => {
  test("temperatures read in kelvin", () => {
    expect(colorPresetName(0x05)).toEqual({ kelvin: "6 500 K" });
    expect(colorPresetName(0x09)).toEqual({ kelvin: "10 000 K" });
  });

  test("named and user presets", () => {
    expect(colorPresetName(0x01)).toEqual({ key: "srgb" });
    expect(colorPresetName(0x02)).toEqual({ key: "native" });
    expect(colorPresetName(0x0b)).toEqual({ user: 1 });
    expect(colorPresetName(0x0d)).toEqual({ user: 3 });
  });

  test("unknown values have no name", () => {
    expect(colorPresetName(0x20)).toBeNull();
  });
});
