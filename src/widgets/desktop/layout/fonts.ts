/** The fonts a widget can be written in, and how large a time can be in each. Pure. */
import type { MessageKey } from "../../../i18n/messages/en";

export type FontId = "sans" | "poster" | "stencil" | "mono" | "serif" | "round" | "dots" | "wide";

export interface WidgetFont {
  /** Saved with the widget: never rename one. */
  id: FontId;
  labelKey: MessageKey;
  family: string;
  /** The weight its large digits take. */
  weight: number;
  /** Everything below in em, measured on the font itself. The widest digit. */
  digit: number;
  colon: number;
  /** Taken off both sides of a colon that is as wide as a digit. */
  colonTrim: number;
  cap: number;
  /** Raises the colon from the line to the middle of the digits. */
  colonLift: number;
  tracking: number;
  /** An average letter in a sentence, spaces included. */
  letter: number;
}

/** The first one is what an unknown font falls back to. */
export const WIDGET_FONTS: readonly [WidgetFont, ...WidgetFont[]] = [
  {
    id: "sans",
    labelKey: "desktop.font.sans",
    family: '"Geist Variable", var(--font-sans)',
    weight: 600,
    digit: 0.624,
    colon: 0.306,
    colonTrim: 0,
    cap: 0.71,
    colonLift: 0.09,
    tracking: -0.04,
    letter: 0.5,
  },
  {
    id: "poster",
    labelKey: "desktop.font.poster",
    family: '"Big Shoulders Variable", "Bahnschrift Condensed", sans-serif',
    weight: 800,
    digit: 0.513,
    colon: 0.26,
    colonTrim: 0.01,
    cap: 0.8,
    colonLift: 0.18,
    tracking: 0,
    letter: 0.42,
  },
  {
    id: "stencil",
    labelKey: "desktop.font.stencil",
    family: '"Big Shoulders Stencil Variable", "Bahnschrift Condensed", sans-serif',
    weight: 800,
    digit: 0.549,
    colon: 0.26,
    colonTrim: 0.01,
    cap: 0.8,
    colonLift: 0.18,
    tracking: 0,
    letter: 0.42,
  },
  {
    id: "mono",
    labelKey: "desktop.font.mono",
    family: '"Geist Mono Variable", var(--font-mono)',
    weight: 500,
    digit: 0.6,
    colon: 0.6,
    colonTrim: 0.14,
    cap: 0.71,
    colonLift: 0.09,
    tracking: -0.04,
    letter: 0.6,
  },
  {
    id: "serif",
    labelKey: "desktop.font.serif",
    family: '"Bodoni Moda Variable", Georgia, serif',
    weight: 500,
    digit: 0.616,
    colon: 0.234,
    colonTrim: 0,
    cap: 0.75,
    colonLift: 0.11,
    tracking: -0.01,
    letter: 0.5,
  },
  {
    id: "round",
    labelKey: "desktop.font.round",
    family: '"Quicksand Variable", var(--font-sans)',
    weight: 700,
    digit: 0.614,
    colon: 0.273,
    colonTrim: 0,
    cap: 0.7,
    colonLift: 0.085,
    tracking: -0.02,
    letter: 0.51,
  },
  {
    id: "dots",
    labelKey: "desktop.font.dots",
    family: '"Doto Variable", var(--font-mono)',
    weight: 900,
    digit: 0.6,
    colon: 0.6,
    colonTrim: 0.12,
    cap: 0.7,
    colonLift: 0.1,
    tracking: 0,
    letter: 0.6,
  },
  {
    id: "wide",
    labelKey: "desktop.font.wide",
    family: '"Unbounded Variable", var(--font-sans)',
    weight: 600,
    digit: 0.78,
    colon: 0.319,
    colonTrim: 0,
    cap: 0.75,
    colonLift: 0.11,
    tracking: -0.03,
    letter: 0.64,
  },
];

/** `id` as saved; the design's own font when it is empty or from a newer version. */
export function fontOf(id: string, fallback: FontId = "sans"): WidgetFont {
  const named = (wanted: string) => WIDGET_FONTS.find((font) => font.id === wanted);
  return named(id) ?? named(fallback) ?? WIDGET_FONTS[0];
}

/** What is written: "09:41" is 4 digits and a colon. */
export interface TimeShape {
  digits: number;
  colons: number;
  /** Followed by AM or PM, smaller. */
  period?: boolean;
}

/** Room for AM/PM and the space before it, in em of the digits. */
const PERIOD_EM = 0.62;

export function timeWidthEm(font: WidgetFont, { digits, colons, period = false }: TimeShape): number {
  const glyphs = digits * font.digit + colons * (font.colon - 2 * font.colonTrim);
  return glyphs + (digits + colons) * font.tracking + (period ? PERIOD_EM : 0);
}

/** The largest size (px) at which the time fits in a box, its digits standing from edge to edge. */
export function fitTime(font: WidgetFont, shape: TimeShape, box: { width: number; height: number }): number {
  return Math.floor(Math.min(box.width / timeWidthEm(font, shape), box.height / font.cap));
}
