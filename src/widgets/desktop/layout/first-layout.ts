import type { DesktopWidget, PinnedApp } from "../../../shared/types";
import { nearestFree, placeWidgets, PITCH, type Grid, type Spot } from "./grid";
import { newWidget, sizeForCount } from "./groups";
import { cellsOf } from "./widget-kinds";

/** Rows the large calendar needs under the clock, with the music below. */
const TALL_SCREEN_ROWS = 8;

/**
 * What a screen starts with: the time, the month and the music on the left,
 * the dock's pinned apps on the right. Everything can be moved or removed.
 */
export function firstLayout(grid: Grid, pinned: readonly PinnedApp[], appsName: string): DesktopWidget[] {
  const tall = grid.rows >= TALL_SCREEN_ROWS;
  const wanted: DesktopWidget[] = [
    newWidget("clock", "medium", { column: 0, row: 0 }),
    newWidget("calendar", tall ? "large" : "medium", { column: 0, row: 2 }),
    newWidget("music", "medium", { column: 0, row: tall ? 6 : 4 }),
  ];
  if (pinned.length > 0) {
    const size = sizeForCount(pinned.length);
    const [columns] = cellsOf({ kind: "group", design: "", size });
    wanted.push(
      newWidget("group", size, {
        column: Math.max(0, grid.columns - columns),
        row: 0,
        name: appsName,
        items: pinned.map(({ name, path }) => ({ name, target: path })),
      }),
    );
  }
  // A small screen: each one where it really fits, the others left out.
  const spots = new Map(placeWidgets(grid, wanted).map(({ id, column, row }) => [id, { column, row }]));
  return wanted.flatMap((widget) => {
    const spot = spots.get(widget.id);
    return spot ? [{ ...widget, ...spot }] : [];
  });
}

/** Where a new widget goes: the free spot nearest to the middle of the screen. */
export function spotForNew(
  grid: Grid,
  widgets: readonly DesktopWidget[],
  widget: Pick<DesktopWidget, "kind" | "design" | "size">,
): Spot | null {
  const cells = cellsOf(widget);
  const middle = {
    x: grid.x + ((grid.columns - cells[0]) * PITCH) / 2,
    y: grid.y + ((grid.rows - cells[1]) * PITCH) / 2,
  };
  return nearestFree(grid, placeWidgets(grid, widgets), middle, cells);
}
