/** What can be put on the desktop: each kind, its designs, and the sizes of each design. */
import type { MessageKey } from "../../../i18n/messages/en";
import type { DesktopWidget, WidgetKind, WidgetPart, WidgetSize } from "../../../shared/types";
import type { FontId } from "./fonts";

/** Columns and rows of the grid a widget covers. */
export type Cells = readonly [columns: number, rows: number];

export interface SizeOption {
  size: WidgetSize;
  cells: Cells;
  labelKey: MessageKey;
}

export interface DesignInfo {
  /** Saved with the widget: never rename one. */
  id: string;
  labelKey: MessageKey;
  /** From the smallest to the largest. */
  sizes: readonly SizeOption[];
  /** The size a new one takes. */
  initialSize: WidgetSize;
  /** It also reads without its card, on the wallpaper; "initial": that is how a new one starts. */
  bare?: "allowed" | "initial";
  /** A pane of glass whatever the material of the other cards. */
  glass?: boolean;
  parts?: Partial<Record<WidgetPart, PartInfo>>;
  /** The font it is drawn in, when another one can be chosen. */
  font?: FontId;
  /** Designs it took over from: their widgets are drawn with this one. */
  formerIds?: readonly string[];
}

/** Something the design can show or not. */
interface PartInfo {
  /** Shown until the user says otherwise. */
  shown: boolean;
  /** The sizes with room for it; every size when left out. */
  sizes?: readonly WidgetSize[];
}

interface KindInfo {
  labelKey: MessageKey;
  /** The first one is the default. */
  designs: readonly [DesignInfo, ...DesignInfo[]];
}

const SMALL: SizeOption = { size: "small", cells: [2, 2], labelKey: "desktop.size.small" };
const MEDIUM: SizeOption = { size: "medium", cells: [4, 2], labelKey: "desktop.size.medium" };
const LARGE: SizeOption = { size: "large", cells: [4, 4], labelKey: "desktop.size.large" };
/** For the designs drawn in width. */
const LARGE_WIDE: SizeOption = { size: "large", cells: [6, 3], labelKey: "desktop.size.large" };
const HUGE: SizeOption = { size: "huge", cells: [8, 4], labelKey: "desktop.size.huge" };

/** Off until asked for: the lines then go to a translation service. */
const TRANSLATED: DesignInfo["parts"] = { translation: { shown: false } };

export const WIDGET_KINDS: Record<WidgetKind, KindInfo> = {
  clock: {
    labelKey: "desktop.kind.clock",
    designs: [
      {
        id: "digits",
        labelKey: "desktop.design.clock.digits",
        sizes: [SMALL, MEDIUM],
        initialSize: "medium",
        bare: "allowed",
        parts: { date: { shown: true }, seconds: { shown: false }, weather: { shown: false, sizes: ["medium"] } },
        font: "sans",
      },
      {
        id: "poster",
        labelKey: "desktop.design.clock.poster",
        sizes: [MEDIUM, LARGE_WIDE, HUGE],
        initialSize: "huge",
        bare: "initial",
        parts: {
          date: { shown: true },
          seconds: { shown: false },
          weather: { shown: true, sizes: ["large", "huge"] },
          gauges: { shown: true, sizes: ["large", "huge"] },
        },
        font: "stencil",
      },
      {
        id: "duo",
        labelKey: "desktop.design.clock.duo",
        sizes: [MEDIUM, LARGE_WIDE],
        initialSize: "medium",
        bare: "allowed",
        parts: { seconds: { shown: true } },
      },
      {
        id: "dial",
        labelKey: "desktop.design.clock.dial",
        sizes: [SMALL, LARGE],
        initialSize: "small",
        bare: "allowed",
        parts: { date: { shown: false }, seconds: { shown: true } },
        font: "sans",
      },
      {
        id: "flip",
        labelKey: "desktop.design.clock.flip",
        sizes: [MEDIUM, LARGE_WIDE],
        initialSize: "medium",
        bare: "allowed",
        parts: { date: { shown: true, sizes: ["large"] }, seconds: { shown: false } },
        font: "poster",
      },
      {
        id: "stack",
        labelKey: "desktop.design.clock.stack",
        sizes: [SMALL, LARGE],
        initialSize: "small",
        bare: "allowed",
        parts: { date: { shown: true }, seconds: { shown: false } },
        font: "poster",
      },
      {
        id: "ring",
        labelKey: "desktop.design.clock.ring",
        sizes: [SMALL, LARGE],
        initialSize: "small",
        bare: "allowed",
        parts: { date: { shown: true } },
        font: "sans",
      },
    ],
  },
  calendar: {
    labelKey: "desktop.kind.calendar",
    designs: [
      {
        id: "page",
        labelKey: "desktop.design.calendar.page",
        sizes: [SMALL, MEDIUM, LARGE],
        initialSize: "large",
        bare: "allowed",
        font: "sans",
      },
      {
        id: "week",
        labelKey: "desktop.design.calendar.week",
        sizes: [MEDIUM],
        initialSize: "medium",
        bare: "allowed",
        font: "sans",
      },
      {
        id: "dots",
        labelKey: "desktop.design.calendar.dots",
        sizes: [SMALL, MEDIUM, LARGE],
        initialSize: "medium",
        bare: "allowed",
        font: "poster",
      },
      {
        id: "year",
        labelKey: "desktop.design.calendar.year",
        sizes: [SMALL, MEDIUM],
        initialSize: "medium",
        bare: "allowed",
        font: "sans",
      },
      {
        id: "arc",
        labelKey: "desktop.design.calendar.arc",
        sizes: [SMALL, MEDIUM, LARGE],
        initialSize: "large",
        font: "sans",
      },
    ],
  },
  weather: {
    labelKey: "desktop.kind.weather",
    designs: [
      {
        id: "now",
        labelKey: "desktop.design.weather.now",
        sizes: [SMALL, MEDIUM, LARGE],
        initialSize: "medium",
        bare: "allowed",
      },
      { id: "sky", labelKey: "desktop.design.weather.sky", sizes: [SMALL, MEDIUM], initialSize: "medium" },
      {
        id: "days",
        labelKey: "desktop.design.weather.days",
        sizes: [MEDIUM, LARGE],
        initialSize: "medium",
        bare: "allowed",
      },
      {
        id: "dots",
        labelKey: "desktop.design.weather.dots",
        sizes: [SMALL, MEDIUM],
        initialSize: "small",
        bare: "allowed",
      },
    ],
  },
  system: {
    labelKey: "desktop.kind.system",
    designs: [
      {
        id: "rings",
        labelKey: "desktop.design.system.rings",
        sizes: [SMALL, MEDIUM],
        initialSize: "medium",
        bare: "allowed",
      },
      {
        id: "graph",
        labelKey: "desktop.design.system.graph",
        sizes: [SMALL, MEDIUM, LARGE],
        initialSize: "medium",
      },
      {
        id: "segments",
        labelKey: "desktop.design.system.segments",
        sizes: [SMALL, MEDIUM],
        initialSize: "medium",
        bare: "allowed",
      },
    ],
  },
  storage: {
    labelKey: "desktop.kind.storage",
    designs: [
      {
        id: "bars",
        labelKey: "desktop.design.storage.bars",
        sizes: [SMALL, MEDIUM],
        initialSize: "medium",
        bare: "allowed",
      },
      {
        id: "ring",
        labelKey: "desktop.design.storage.ring",
        sizes: [SMALL, MEDIUM],
        initialSize: "small",
        bare: "allowed",
      },
      {
        id: "blocks",
        labelKey: "desktop.design.storage.blocks",
        sizes: [SMALL, MEDIUM],
        initialSize: "small",
        bare: "allowed",
      },
    ],
  },
  battery: {
    labelKey: "desktop.kind.battery",
    designs: [
      {
        id: "cells",
        labelKey: "desktop.design.battery.cells",
        sizes: [SMALL, MEDIUM],
        initialSize: "small",
        bare: "allowed",
      },
      {
        id: "ring",
        labelKey: "desktop.design.battery.ring",
        sizes: [SMALL],
        initialSize: "small",
        bare: "allowed",
      },
      { id: "level", labelKey: "desktop.design.battery.level", sizes: [SMALL], initialSize: "small" },
    ],
  },
  music: {
    labelKey: "desktop.kind.music",
    designs: [
      {
        id: "card",
        labelKey: "desktop.design.music.card",
        sizes: [SMALL, MEDIUM, LARGE_WIDE],
        initialSize: "large",
        bare: "allowed",
        formerIds: ["title"],
      },
      {
        id: "photo",
        labelKey: "desktop.design.music.photo",
        sizes: [SMALL, MEDIUM, LARGE],
        initialSize: "medium",
        formerIds: ["cover"],
      },
      {
        id: "disc",
        labelKey: "desktop.design.music.disc",
        sizes: [SMALL, MEDIUM, LARGE],
        initialSize: "large",
        bare: "allowed",
        formerIds: ["vinyl"],
      },
      {
        id: "glass",
        labelKey: "desktop.design.music.glass",
        sizes: [SMALL, MEDIUM, { size: "large", cells: [4, 3], labelKey: "desktop.size.large" }],
        initialSize: "large",
        glass: true,
      },
      {
        id: "bar",
        labelKey: "desktop.design.music.bar",
        sizes: [
          { size: "medium", cells: [4, 1], labelKey: "desktop.size.medium" },
          { size: "large", cells: [6, 1], labelKey: "desktop.size.large" },
        ],
        initialSize: "medium",
        bare: "allowed",
      },
    ],
  },
  lyrics: {
    labelKey: "desktop.kind.lyrics",
    designs: [
      {
        id: "flow",
        labelKey: "desktop.design.lyrics.flow",
        sizes: [LARGE, { size: "huge", cells: [6, 4], labelKey: "desktop.size.huge" }],
        initialSize: "large",
        parts: TRANSLATED,
        font: "sans",
      },
      {
        id: "line",
        labelKey: "desktop.design.lyrics.line",
        sizes: [
          MEDIUM,
          { size: "large", cells: [6, 2], labelKey: "desktop.size.large" },
          { size: "huge", cells: [8, 3], labelKey: "desktop.size.huge" },
        ],
        initialSize: "large",
        bare: "initial",
        parts: TRANSLATED,
        font: "poster",
      },
      {
        id: "player",
        labelKey: "desktop.design.lyrics.player",
        sizes: [LARGE_WIDE, HUGE],
        initialSize: "large",
        parts: TRANSLATED,
        font: "sans",
      },
      {
        id: "strip",
        labelKey: "desktop.design.lyrics.strip",
        sizes: [
          { size: "medium", cells: [6, 1], labelKey: "desktop.size.medium" },
          { size: "large", cells: [8, 1], labelKey: "desktop.size.large" },
        ],
        initialSize: "medium",
        bare: "allowed",
        parts: TRANSLATED,
        font: "sans",
      },
    ],
  },
  group: {
    labelKey: "desktop.kind.group",
    designs: [
      {
        id: "grid",
        labelKey: "desktop.design.group.grid",
        // It also folds into a single tile, like an icon.
        sizes: [
          { size: "small", cells: [1, 1], labelKey: "desktop.size.mini" },
          { size: "medium", cells: [2, 2], labelKey: "desktop.size.small" },
          { size: "wide", cells: [4, 2], labelKey: "desktop.size.medium" },
          { size: "large", cells: [4, 4], labelKey: "desktop.size.large" },
        ],
        initialSize: "medium",
      },
      {
        id: "shelf",
        labelKey: "desktop.design.group.shelf",
        sizes: [
          { size: "medium", cells: [4, 1], labelKey: "desktop.size.medium" },
          { size: "wide", cells: [6, 1], labelKey: "desktop.size.large" },
        ],
        initialSize: "medium",
        bare: "allowed",
      },
      {
        id: "list",
        labelKey: "desktop.design.group.list",
        sizes: [
          { size: "medium", cells: [2, 4], labelKey: "desktop.size.column" },
          { size: "wide", cells: [4, 2], labelKey: "desktop.size.medium" },
          { size: "large", cells: [4, 4], labelKey: "desktop.size.large" },
        ],
        initialSize: "wide",
      },
    ],
  },
};

/** The order of the gallery: the time and the day first, what starts things last. */
export const KIND_ORDER: readonly WidgetKind[] = [
  "clock",
  "calendar",
  "weather",
  "system",
  "storage",
  "battery",
  "music",
  "lyrics",
  "group",
];

type Drawn = Pick<DesktopWidget, "kind" | "design" | "size">;

/** An unknown design (a file from a newer version) falls back to the first one. */
export function designOf({ kind, design }: Pick<DesktopWidget, "kind" | "design">): DesignInfo {
  const { designs } = WIDGET_KINDS[kind];
  const named = designs.find(({ id }) => id === design);
  return named ?? designs.find(({ formerIds }) => formerIds?.includes(design)) ?? designs[0];
}

/** What the widget can show at its size, and what it does show. */
export function partsOf(widget: Drawn & Pick<DesktopWidget, "parts">): { part: WidgetPart; shown: boolean }[] {
  const { parts = {} } = designOf(widget);
  return (Object.entries(parts) as [WidgetPart, PartInfo][])
    .filter(([, { sizes }]) => !sizes || sizes.includes(widget.size))
    .map(([part, { shown }]) => ({ part, shown: widget.parts[part] ?? shown }));
}

export function showsPart(widget: Drawn & Pick<DesktopWidget, "parts">, wanted: WidgetPart): boolean {
  return partsOf(widget).some(({ part, shown }) => part === wanted && shown);
}

/** A size the design does not have falls back to its first one. */
export function cellsOf(widget: Drawn): Cells {
  const { sizes } = designOf(widget);
  return (sizes.find(({ size }) => size === widget.size) ?? (sizes[0] as SizeOption)).cells;
}

/** Changing the design keeps the size when the new one has it, else takes the closest in area. */
export function sizeForDesign(widget: Drawn, design: DesignInfo): WidgetSize {
  if (design.sizes.some(({ size }) => size === widget.size)) return widget.size;
  const [columns, rows] = cellsOf(widget);
  const gap = ({ cells }: SizeOption) => Math.abs(cells[0] * cells[1] - columns * rows);
  return [...design.sizes].sort((left, right) => gap(left) - gap(right))[0]?.size ?? design.initialSize;
}
