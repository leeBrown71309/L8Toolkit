/** The colours a clock can be written in. Pure. */
import type { CSSProperties } from "react";

import type { MessageKey } from "../../../i18n/messages/en";
import { isLightColor, normalizeHex } from "../../../shared/color";
import type { DesktopWidget, WidgetKind } from "../../../shared/types";

export interface WidgetColor {
  /** Saved with the widget: never rename one. */
  id: string;
  labelKey: MessageKey;
  /** Light enough for a dark card and for the wallpaper; darkened on a light background (desktop-cards.css). */
  value: string;
}

/** Light tones: what a clock is read against is most often dark (a card, a wallpaper). */
export const WIDGET_COLORS: readonly WidgetColor[] = [
  { id: "cream", labelKey: "desktop.color.cream", value: "#f3e6c8" },
  { id: "amber", labelKey: "desktop.color.amber", value: "#f7b955" },
  { id: "coral", labelKey: "desktop.color.coral", value: "#ff8a6e" },
  { id: "rose", labelKey: "desktop.color.rose", value: "#ff93b8" },
  { id: "lilac", labelKey: "desktop.color.lilac", value: "#c6a8ff" },
  { id: "sky", labelKey: "desktop.color.sky", value: "#80c8ff" },
  { id: "mint", labelKey: "desktop.color.mint", value: "#7fe3c2" },
  { id: "lime", labelKey: "desktop.color.lime", value: "#cdeb6c" },
];

/** The kinds whose words can take another colour. */
const COLORED_KINDS: ReadonlySet<WidgetKind> = new Set(["clock"]);

export function hasColors(kind: WidgetKind): boolean {
  return COLORED_KINDS.has(kind);
}

/** A colour of one's own, saved as its code. */
export const CUSTOM_COLOR = "custom";

/** A code typed by the user (#rrggbb), lowercase; null for anything else. */
export function customColor(color: string | undefined): string | null {
  if (!color?.startsWith("#") || color.length !== 7) return null;
  return normalizeHex(color);
}

/**
 * The colour chosen by hand; undefined: the design's own (an unknown one too).
 * A code of one's own is the `CUSTOM_COLOR` entry, with that code as its value.
 */
export function colorOf(widget: Pick<DesktopWidget, "kind" | "color">): WidgetColor | undefined {
  if (!hasColors(widget.kind) || !widget.color) return undefined;
  const custom = customColor(widget.color);
  if (custom) return { id: CUSTOM_COLOR, labelKey: "desktop.color.custom", value: custom };
  return WIDGET_COLORS.find(({ id }) => id === widget.color);
}

export interface ColorLook {
  style: CSSProperties;
  /** A code of one's own is drawn as it is; a preset is darkened on a light background to stay readable. */
  exact: boolean;
}

/** What the view of a coloured widget carries: desktop-cards.css turns it into its inks. */
export function colorLook(widget: Pick<DesktopWidget, "kind" | "color">): ColorLook | undefined {
  const color = colorOf(widget);
  if (!color) return undefined;
  const exact = color.id === CUSTOM_COLOR;
  // What is written on the colour itself (a filled seconds badge): readable on a dark code too.
  const ink = !exact || isLightColor(color.value) ? "#141416" : "#ffffff";
  return { style: { "--widget-color": color.value, "--widget-color-ink": ink } as CSSProperties, exact };
}
