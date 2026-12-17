import { useCallback, useEffect, useRef, useState } from "react";

import { backend, isTauriRuntime } from "../../shared/backend";
import type { DesktopSnapshot, DesktopWidget, Material } from "../../shared/types";

/** Rust places the hidden window right after creating it: how long to wait for that at most. */
const SIZE_GRACE_MS = 1000;
/** A window narrower than this share of its screen is not placed yet. */
const PLACED_SHARE = 0.9;

export interface Viewport {
  width: number;
  height: number;
  /** The window has its final size: spots can be chosen. */
  settled: boolean;
}

const isPlaced = () => !isTauriRuntime || window.innerWidth >= window.screen.width * PLACED_SHARE;

const readViewport = (late: boolean): Viewport => ({
  width: window.innerWidth,
  height: window.innerHeight,
  settled: late || isPlaced(),
});

export function useViewport(): Viewport {
  const [viewport, setViewport] = useState(() => readViewport(false));
  useEffect(() => {
    let late = false;
    const read = () => setViewport(readViewport(late));
    const timer = window.setTimeout(() => {
      late = true;
      read();
    }, SIZE_GRACE_MS);
    window.addEventListener("resize", read);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", read);
    };
  }, []);
  return viewport;
}

/** This screen's widgets. Every change is drawn at once, and saved. */
export function useDesktopWidgets() {
  const [snapshot, setSnapshot] = useState<DesktopSnapshot | null>(null);
  const [widgets, setWidgets] = useState<DesktopWidget[] | null>(null);
  const current = useRef<DesktopWidget[]>([]);

  useEffect(() => {
    let alive = true;
    backend
      .desktopState()
      .then((state) => {
        if (!alive) return;
        current.current = state.widgets ?? [];
        setWidgets(state.widgets);
        setSnapshot(state);
      })
      .catch((error: unknown) => console.error("Cannot read the desktop widgets", error));
    return () => {
      alive = false;
    };
  }, []);

  /** From the latest widgets, even several times before the next drawing. */
  const change = useCallback((next: (widgets: DesktopWidget[]) => DesktopWidget[]) => {
    current.current = next(current.current);
    setWidgets(current.current);
    backend
      .desktopSaveLayout(current.current)
      .catch((error: unknown) => console.error("Cannot save the desktop widgets", error));
  }, []);

  return { snapshot, widgets, change };
}

/** The time, refreshed as each minute starts. */
export function useMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    const schedule = () => {
      // A little late rather than early: the displayed minute must have changed.
      timer = window.setTimeout(() => {
        setNow(new Date());
        schedule();
      }, 60_020 - (Date.now() % 60_000));
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, []);
  return now;
}

/** The wallpaper is blurred once, at this share of its size: far cheaper than a live filter per card. */
const BLUR_SCALE = 0.25;
/** Same blurs as `--backdrop-blur` in tokens.css. */
const BLUR_PX: Partial<Record<Material, number>> = { mica: 70, acrylic: 26 };

async function blurWallpaper(source: string, blur: number, width: number, height: number): Promise<string> {
  const image = new Image();
  image.src = source;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * BLUR_SCALE);
  canvas.height = Math.round(height * BLUR_SCALE);
  const context = canvas.getContext("2d");
  if (!context) return source;
  const radius = blur * BLUR_SCALE;
  context.filter = `blur(${radius}px)`;
  // Laid out as Windows does ("Fill"), and past the edges, or they would fade.
  const bleed = radius * 2;
  const cover = Math.max(
    (canvas.width + 2 * bleed) / image.naturalWidth,
    (canvas.height + 2 * bleed) / image.naturalHeight,
  );
  const drawnWidth = image.naturalWidth * cover;
  const drawnHeight = image.naturalHeight * cover;
  context.drawImage(image, (canvas.width - drawnWidth) / 2, (canvas.height - drawnHeight) / 2, drawnWidth, drawnHeight);
  return canvas.toDataURL("image/jpeg", 0.92);
}

/** What Mica and Acrylic cards let through; null for the other materials. */
export function useGlassWallpaper(material: Material | undefined, { width, height }: Viewport): string | null {
  const [wallpaper, setWallpaper] = useState<string | null>(null);
  const blur = material ? BLUR_PX[material] : undefined;
  useEffect(() => {
    if (!blur) {
      setWallpaper(null);
      return;
    }
    let alive = true;
    backend
      .getWallpaper()
      .then((image) => (image ? blurWallpaper(image, blur, width, height) : null))
      .then((image) => {
        if (alive) setWallpaper(image);
      })
      .catch((error: unknown) => console.error("Cannot load the wallpaper", error));
    return () => {
      alive = false;
    };
  }, [blur, width, height]);
  return wallpaper;
}
