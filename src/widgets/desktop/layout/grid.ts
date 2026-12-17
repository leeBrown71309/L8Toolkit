/**
 * The desktop's grid: where widgets can stand. Pure, so it can be tested.
 * Widgets never overlap and never push each other: one dropped on a taken
 * spot goes to the nearest free one.
 */
import type { DesktopWidget } from "../../../shared/types";
import { cellsOf, type Cells } from "./widget-kinds";

export const CELL = 68;
export const GAP = 12;
/** From one cell to the next. */
export const PITCH = CELL + GAP;

/** Kept free for the notch and the status area, and for the dock or the taskbar. */
const TOP_ROOM = 48;
const BOTTOM_ROOM = 72;
const SIDE_ROOM = 24;

export interface Grid {
  columns: number;
  rows: number;
  /** Top left corner of the first cell (CSS px). */
  x: number;
  y: number;
}

export interface Spot {
  column: number;
  row: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A widget and the cells it covers. */
export interface Placed extends Spot {
  id: string;
  cells: Cells;
}

/** As many cells as the screen holds, centred in what the bars leave. */
export function measureGrid(width: number, height: number): Grid {
  const columns = Math.max(1, Math.floor((width - 2 * SIDE_ROOM + GAP) / PITCH));
  const rows = Math.max(1, Math.floor((height - TOP_ROOM - BOTTOM_ROOM + GAP) / PITCH));
  return {
    columns,
    rows,
    x: Math.round((width - (columns * PITCH - GAP)) / 2),
    y: Math.round(TOP_ROOM + (height - TOP_ROOM - BOTTOM_ROOM - (rows * PITCH - GAP)) / 2),
  };
}

export function boxAt(grid: Grid, { column, row }: Spot, [columns, rows]: Cells): Box {
  return {
    x: grid.x + column * PITCH,
    y: grid.y + row * PITCH,
    w: columns * PITCH - GAP,
    h: rows * PITCH - GAP,
  };
}

/** The spot lies on the grid and nothing else (but `except`) stands there. */
export function isFree(
  grid: Grid,
  placed: readonly Placed[],
  spot: Spot,
  [columns, rows]: Cells,
  except?: string,
): boolean {
  const { column, row } = spot;
  if (column < 0 || row < 0 || column + columns > grid.columns || row + rows > grid.rows) return false;
  return !placed.some((other) => {
    if (other.id === except) return false;
    const [otherColumns, otherRows] = other.cells;
    return (
      column < other.column + otherColumns &&
      column + columns > other.column &&
      row < other.row + otherRows &&
      row + rows > other.row
    );
  });
}

/** The free spot nearest to a point of the screen, or null on a full desktop. */
export function nearestFree(
  grid: Grid,
  placed: readonly Placed[],
  point: { x: number; y: number },
  cells: Cells,
  except?: string,
): Spot | null {
  let best: (Spot & { distance: number }) | null = null;
  for (let row = 0; row < grid.rows; row += 1) {
    for (let column = 0; column < grid.columns; column += 1) {
      if (!isFree(grid, placed, { column, row }, cells, except)) continue;
      const distance = Math.hypot(grid.x + column * PITCH - point.x, grid.y + row * PITCH - point.y);
      if (!best || distance < best.distance) best = { column, row, distance };
    }
  }
  return best && { column: best.column, row: best.row };
}

/**
 * Where each widget stands on this screen. Most stay where they were put; on a
 * smaller screen, those that no longer fit go to the nearest free spot, and
 * those without any room are left out. The saved layout is not touched, so
 * everything comes back with the larger screen.
 */
export function placeWidgets(grid: Grid, widgets: readonly DesktopWidget[]): Placed[] {
  const placed: Placed[] = [];
  const homeless: DesktopWidget[] = [];
  for (const widget of widgets) {
    const cells = cellsOf(widget);
    if (isFree(grid, placed, widget, cells)) {
      placed.push({ id: widget.id, column: widget.column, row: widget.row, cells });
    } else {
      homeless.push(widget);
    }
  }
  for (const widget of homeless) {
    const cells = cellsOf(widget);
    const wanted = { x: grid.x + widget.column * PITCH, y: grid.y + widget.row * PITCH };
    const spot = nearestFree(grid, placed, wanted, cells);
    if (spot) placed.push({ id: widget.id, ...spot, cells });
  }
  return placed;
}
