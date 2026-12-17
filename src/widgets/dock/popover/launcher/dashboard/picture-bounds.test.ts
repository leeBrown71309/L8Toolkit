import { describe, expect, test } from "bun:test";

import { transparentMargins } from "./picture-bounds";

/** An image from rows of characters: "#" is opaque, "." transparent, "-" a faint trace. */
function image(rows: string[]): [number[], number, number] {
  const alpha = { "#": 255, "-": 10, ".": 0 } as Record<string, number>;
  const pixels = rows.flatMap((row) => [...row].flatMap((pixel) => [0, 0, 0, alpha[pixel] ?? 0]));
  return [pixels, rows[0]?.length ?? 0, rows.length];
}

describe("transparentMargins", () => {
  test("measures the empty room on each side", () => {
    expect(transparentMargins(...image(["....", ".#..", ".##.", ".#.."]))).toEqual({
      top: 0.25,
      right: 0.25,
      bottom: 0,
      left: 0.25,
    });
  });

  test("leaves a picture without transparency whole", () => {
    expect(transparentMargins(...image(["##", "##"]))).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
  });

  test("ignores the faint traces around a cut-out", () => {
    expect(transparentMargins(...image(["-...", "..#.", "....", "...-"]))?.top).toBe(0.25);
  });

  test("finds nothing in an empty picture", () => {
    expect(transparentMargins(...image(["..", ".."]))).toBeNull();
  });
});
