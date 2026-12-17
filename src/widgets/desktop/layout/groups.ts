/** App groups: where their icons go, and how they are made. Pure. */
import type { DesktopItem, DesktopWidget, GroupItem, WidgetSize } from "../../../shared/types";
import { nearestFree, placeWidgets, PITCH, type Box, type Grid } from "./grid";
import { cellsOf } from "./widget-kinds";

/** The designs of a group: icons in a square, in one line, or with their names beside them. */
export type GroupDesign = "grid" | "shelf" | "list";

export const groupDesign = (design: string): GroupDesign =>
  design === "shelf" || design === "list" ? design : "grid";

/** How a group is drawn: one of its sizes, or unfolded over its neighbours. */
export type GroupMode = WidgetSize | "open";

/** Icons are laid out in a box of this size and only ever scaled down, which keeps them sharp. */
export const ICON_BOX = 44;
/** The single icon of a tile with one app. */
const LONE_ICON = 42;

export interface IconPlace {
  x: number;
  y: number;
  scale: number;
}

export interface GroupLayout {
  /** One per item; null: no room, the item waits behind the "+N" tile. */
  places: (IconPlace | null)[];
  /** Room for the name beside an icon (px), in a list. */
  label?: number;
  /** The "+N" tile, when some items have no room. */
  more: (IconPlace & { count: number }) | null;
}

interface GridOfIcons {
  columns: number;
  /** Centre of the first icon. */
  left: number;
  top: number;
  stepX: number;
  stepY: number;
  size: number;
  capacity: number;
  /** Room for the name beside an icon (px). */
  label?: number;
}

const ICON_GRIDS: Record<Exclude<GroupMode, "huge">, GridOfIcons> = {
  small: { columns: 2, left: 22, top: 22, stepX: 24, stepY: 24, size: 20, capacity: 4 },
  medium: { columns: 2, left: 45, top: 59, stepX: 58, stepY: 51, size: 38, capacity: 4 },
  wide: { columns: 5, left: 42, top: 59, stepX: 56, stepY: 51, size: 38, capacity: 10 },
  // With names under the icons.
  large: { columns: 4, left: 49, top: 64, stepX: 70, stepY: 84, size: 44, capacity: 12 },
  open: { columns: 4, left: 49, top: 64, stepX: 70, stepY: 84, size: 44, capacity: Number.POSITIVE_INFINITY },
};

/** One line of icons, as in a dock. */
const SHELF_GRIDS: Partial<Record<GroupMode, GridOfIcons>> = {
  medium: { columns: 5, left: 42, top: 34, stepX: 56, stepY: 0, size: 42, capacity: 5 },
  wide: { columns: 8, left: 38, top: 34, stepX: 56, stepY: 0, size: 42, capacity: 8 },
};

/** Small icons, each with its name on its right (see `.desk-group[data-design="list"]`). */
const LIST_GRIDS: Partial<Record<GroupMode, GridOfIcons>> = {
  medium: { columns: 1, left: 29, top: 54, stepX: 0, stepY: 37, size: 28, capacity: 7, label: 84 },
  wide: { columns: 2, left: 29, top: 50, stepX: 144, stepY: 35, size: 26, capacity: 6, label: 98 },
  large: { columns: 2, left: 30, top: 54, stepX: 144, stepY: 37, size: 28, capacity: 14, label: 98 },
};

function gridOf(mode: GroupMode, design: GroupDesign): GridOfIcons {
  const own = { grid: undefined, shelf: SHELF_GRIDS, list: LIST_GRIDS }[design]?.[mode];
  // Unfolded, every design is the same card.
  return own ?? ICON_GRIDS[mode === "huge" ? "large" : mode];
}

function placeAt(grid: GridOfIcons, index: number): IconPlace {
  return {
    x: grid.left + (index % grid.columns) * grid.stepX - grid.size / 2,
    y: grid.top + Math.floor(index / grid.columns) * grid.stepY - grid.size / 2,
    scale: grid.size / ICON_BOX,
  };
}

export function groupLayout(mode: GroupMode, count: number, design: GroupDesign = "grid"): GroupLayout {
  const grid = gridOf(mode, design);
  if (mode === "small" && count === 1) {
    const margin = (PITCH - 12 - LONE_ICON) / 2;
    return { places: [{ x: margin, y: margin, scale: LONE_ICON / ICON_BOX }], more: null };
  }
  const overflows = count > grid.capacity;
  // The closed tile only hints at its content: four icons, no counter.
  const counts = overflows && mode !== "small";
  const shown = counts ? grid.capacity - 1 : Math.min(count, grid.capacity);
  const places = Array.from({ length: count }, (_, index) => (index < shown ? placeAt(grid, index) : null));
  const more = counts ? { ...placeAt(grid, grid.capacity - 1), count: count - shown } : null;
  return { places, more, label: grid.label };
}

const OPEN_PADDING = 40;
const OPEN_ROW = 84;
const OPEN_BOTTOM = 4;

/** Kept free around an unfolded group; the notch takes more at the top. */
const OPEN_MARGIN = 12;
const OPEN_TOP = 44;

/**
 * Where a group unfolds: from its own corner, towards the middle of the
 * screen, and entirely visible.
 */
export function openGroupBox(
  home: Box,
  count: number,
  viewport: { width: number; height: number },
  bottomInset: number,
): Box {
  const w = Math.min(4, count) === 4 ? 308 : 238;
  const h = OPEN_PADDING + Math.max(1, Math.ceil(count / 4)) * OPEN_ROW + OPEN_BOTTOM;
  const onLeft = home.x + home.w / 2 < viewport.width / 2;
  const onTop = home.y + home.h / 2 < viewport.height / 2;
  const x = onLeft ? home.x : home.x + home.w - w;
  const y = onTop ? home.y : home.y + home.h - h;
  return {
    x: Math.max(OPEN_MARGIN, Math.min(x, viewport.width - OPEN_MARGIN - w)),
    y: Math.max(OPEN_TOP, Math.min(y, viewport.height - bottomInset - OPEN_MARGIN - h)),
    w,
    h,
  };
}

export function overlaps(left: Box, right: Box): boolean {
  const across = left.x < right.x + right.w && left.x + left.w > right.x;
  return across && left.y < right.y + right.h && left.y + left.h > right.y;
}

/** The smallest size that shows every item, or the largest one. */
export function sizeForCount(count: number): WidgetSize {
  if (count <= 4) return "medium";
  return count <= 10 ? "wide" : "large";
}

export function newWidget(
  kind: DesktopWidget["kind"],
  size: WidgetSize,
  patch: Partial<DesktopWidget> = {},
): DesktopWidget {
  const id = crypto.randomUUID();
  const blank = { column: 0, row: 0, design: "", bare: false, locked: false, font: "", parts: {}, name: "", items: [] };
  return { id, kind, size, ...blank, ...patch };
}

/** Takes an item out of a group; a group left empty goes away. */
export function withoutItem(widgets: readonly DesktopWidget[], groupId: string, target: string): DesktopWidget[] {
  return widgets
    .map((widget) =>
      widget.id === groupId ? { ...widget, items: widget.items.filter((item) => item.target !== target) } : widget,
    )
    .filter((widget) => widget.id !== groupId || widget.items.length > 0);
}

/** Moves an item into another group (once, even if it is already there). */
export function moveItem(
  widgets: readonly DesktopWidget[],
  from: string,
  to: string,
  item: GroupItem,
): DesktopWidget[] {
  return withoutItem(widgets, from, item.target).map((widget) =>
    widget.id === to && !widget.items.some((other) => other.target === item.target)
      ? { ...widget, items: [...widget.items, item] }
      : widget,
  );
}

/**
 * Groups made from what lies on the Desktop and is in no group yet: apps,
 * folders, files. They are put from the right side of the screen, smaller
 * when there is not enough room.
 */
export function tidyGroups(
  grid: Grid,
  widgets: readonly DesktopWidget[],
  items: readonly DesktopItem[],
  names: Record<DesktopItem["kind"], string>,
): DesktopWidget[] {
  const known = new Set(widgets.flatMap((widget) => widget.items.map((item) => item.target.toLowerCase())));
  const result = [...widgets];
  for (const kind of ["app", "folder", "file"] as const) {
    const found = items.filter((item) => item.kind === kind && !known.has(item.path.toLowerCase()));
    if (found.length === 0) continue;
    const group = newWidget("group", sizeForCount(found.length), {
      name: names[kind],
      items: found.map(({ name, path }) => ({ name, target: path })),
    });
    const placed = placeWidgets(grid, result);
    const sizes: WidgetSize[] = ["large", "wide", "medium", "small"];
    for (const size of sizes.slice(sizes.indexOf(group.size))) {
      const cells = cellsOf({ kind: "group", design: "", size });
      const spot = nearestFree(grid, placed, { x: grid.x + grid.columns * PITCH, y: grid.y }, cells);
      if (!spot) continue;
      result.push({ ...group, size, ...spot });
      break;
    }
  }
  return result;
}
