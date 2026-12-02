import type { MessageKey } from "../i18n/messages/en";

/** Reads `#rrggbb` or `rrggbb` (any case) as a lowercase `#rrggbb`; anything else is not a color. */
export function normalizeHex(text: string): string | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(text.trim());
  return match?.[1] ? `#${match[1].toLowerCase()}` : null;
}

/** Relative luminance of a #rrggbb color (WCAG). */
export function luminance(hex: string): number {
  const channel = (offset: number) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** Past this luminance a body color is a light one: dark text, the light theme. */
const LIGHT_SURFACE_LUMINANCE = 0.4;

export function isLightColor(hex: string): boolean {
  return luminance(hex) > LIGHT_SURFACE_LUMINANCE;
}

/**
 * The tokens a custom body color replaces (tokens.css derives the rest from
 * them): the stack of inks, the sidebar, and the folded shapes' black and
 * its text. Dark colors lift toward white for their raised layers, light ones
 * toward black.
 */
export function surfaceTokens(hex: string): Record<string, string> {
  const light = isLightColor(hex);
  const mix = (toward: "white" | "black", percent: number) => `color-mix(in srgb, ${hex}, ${toward} ${percent}%)`;
  return {
    "--ink-1": hex,
    "--ink-2": light ? mix("white", 60) : mix("white", 5),
    "--ink-3": light ? mix("black", 5) : mix("white", 10),
    "--ink-4": light ? mix("black", 9) : mix("white", 16),
    "--sidebar": light ? mix("black", 3) : mix("black", 30),
    "--bezel-black": hex,
    "--media-on-black": light ? "#3b3a40" : "#ebe8e1",
    "--idle-ink": light ? "#19191c" : "#f3f2ef",
    "--idle-ink-dim": light ? "rgb(25 25 28 / 0.68)" : "rgb(243 242 239 / 0.7)",
    "--idle-ink-faint": light ? "rgb(25 25 28 / 0.5)" : "rgb(243 242 239 / 0.58)",
    "--idle-edge-light": light ? "rgb(0 0 0 / 0.14)" : "rgb(255 255 255 / 0.22)",
  };
}

/** The properties `surfaceTokens` sets, to take them off again. */
export const SURFACE_TOKEN_NAMES = Object.keys(surfaceTokens("#000000"));

/** A body color with the accent that goes with it. */
export interface Palette {
  id: string;
  labelKey: MessageKey;
  surface: string;
  accent: string;
}

/** Starting points: a body color and an accent picked to sit well together. */
export const PALETTES: Palette[] = [
  { id: "bordeaux", labelKey: "palette.bordeaux", surface: "#4a1424", accent: "#f0b27a" },
  { id: "crimson", labelKey: "palette.crimson", surface: "#3d1010", accent: "#ff8a65" },
  { id: "amber", labelKey: "palette.amber", surface: "#3a2d0a", accent: "#ffd166" },
  { id: "forest", labelKey: "palette.forest", surface: "#10281d", accent: "#7fd6a0" },
  { id: "ocean", labelKey: "palette.ocean", surface: "#0d2a38", accent: "#5cc8e6" },
  { id: "midnight", labelKey: "palette.midnight", surface: "#101a3a", accent: "#7aa7ff" },
  { id: "plum", labelKey: "palette.plum", surface: "#2a1238", accent: "#d792ff" },
  { id: "slate", labelKey: "palette.slate", surface: "#1c2430", accent: "#9fb4cc" },
  { id: "sand", labelKey: "palette.sand", surface: "#efe6d6", accent: "#b5651d" },
  { id: "mint", labelKey: "palette.mint", surface: "#dff1e8", accent: "#1f8a5b" },
  { id: "sky", labelKey: "palette.sky", surface: "#dcecf8", accent: "#2f7fd1" },
  { id: "blush", labelKey: "palette.blush", surface: "#f6e1e6", accent: "#c2415d" },
];
