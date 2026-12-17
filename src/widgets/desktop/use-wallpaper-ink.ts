import { useCallback, useEffect, useMemo, useState } from "react";

import { backend } from "../../shared/backend";
import type { Box } from "./layout/grid";
import type { Viewport } from "./use-desktop-state";

export type Ink = "light" | "dark";

/** The wallpaper, shrunk to so few pixels that one read of them is free. */
const MAP_COLUMNS = 64;
const MAP_ROWS = 36;
/** Perceived lightness (0 to 255) from which dark words read better than white ones with their shadow. */
const LIGHT_FROM = 182;
/** How far a place must be from that to differ from the rest: one ink for the whole desktop, when it reads. */
const TOLERANCE = 18;

const average = (values: ArrayLike<number>) =>
  Array.from(values).reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);

async function readLightness(source: string, { width, height }: Viewport): Promise<Uint8ClampedArray> {
  const image = new Image();
  image.src = source;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = MAP_COLUMNS;
  canvas.height = MAP_ROWS;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("No canvas to read the wallpaper with");
  // Laid out as Windows does ("Fill").
  const cover = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const drawnWidth = ((image.naturalWidth * cover) / width) * MAP_COLUMNS;
  const drawnHeight = ((image.naturalHeight * cover) / height) * MAP_ROWS;
  context.drawImage(image, (MAP_COLUMNS - drawnWidth) / 2, (MAP_ROWS - drawnHeight) / 2, drawnWidth, drawnHeight);
  const { data } = context.getImageData(0, 0, MAP_COLUMNS, MAP_ROWS);
  return Uint8ClampedArray.from({ length: MAP_COLUMNS * MAP_ROWS }, (_, index) => {
    const at = index * 4;
    return 0.299 * (data[at] ?? 0) + 0.587 * (data[at + 1] ?? 0) + 0.114 * (data[at + 2] ?? 0);
  });
}

interface WallpaperInk {
  image: string | null;
  inkAt: (box: Box) => Ink;
}

/** The wallpaper, and what color words take on it at a given place. */
export function useWallpaperInk(active: boolean, viewport: Viewport): WallpaperInk {
  const { width, height } = viewport;
  const [image, setImage] = useState<string | null>(null);
  const [lightness, setLightness] = useState<Uint8ClampedArray | null>(null);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    backend
      .getWallpaper()
      .then(async (source) => {
        const map = source ? await readLightness(source, viewport) : null;
        if (!alive) return;
        setImage(source);
        setLightness(map);
      })
      .catch((error: unknown) => console.error("Cannot read the wallpaper", error));
    return () => {
      alive = false;
    };
    // `viewport` is a new object at each resize event, its size is what counts.
  }, [active, width, height]);

  const overall = useMemo(() => (lightness ? average(lightness) : 0), [lightness]);
  const inkAt = useCallback(
    (box: Box): Ink => {
      if (!lightness) return "light";
      const column = (x: number) => Math.min(MAP_COLUMNS - 1, Math.max(0, Math.floor((x / width) * MAP_COLUMNS)));
      const row = (y: number) => Math.min(MAP_ROWS - 1, Math.max(0, Math.floor((y / height) * MAP_ROWS)));
      const under: number[] = [];
      for (let y = row(box.y); y <= row(box.y + box.h); y += 1) {
        for (let x = column(box.x); x <= column(box.x + box.w); x += 1) {
          under.push(lightness[y * MAP_COLUMNS + x] ?? 0);
        }
      }
      const threshold = overall >= LIGHT_FROM ? LIGHT_FROM - TOLERANCE : LIGHT_FROM + TOLERANCE;
      return average(under) >= threshold ? "dark" : "light";
    },
    [lightness, overall, width, height],
  );
  return { image, inkAt };
}
