/**
 * The places of the dashboard, what each holds by default, and what else
 * fits there: a desktop widget drawn for its cells, or nothing at all. Pure,
 * unit tested.
 */
import type { StartSlotKind, StartWidget, WidgetKind, WidgetSize } from "../../../../../shared/types";
import { WIDGET_KINDS, type Cells } from "../../../../desktop/layout/widget-kinds";

/** A cell of the panel's grid, from 1 as CSS counts. */
export interface Place {
  column: number;
  row: number;
}

/** What stands in a place: a desktop widget, or one of the panel's own cards. */
export interface SlotWidget {
  kind: StartSlotKind;
  design: string;
  size: WidgetSize;
}

export interface Slot extends Place {
  /** Saved in the settings: never rename one. */
  id: string;
  cells: Cells;
  widget: SlotWidget;
}

/** The panel's own cards, not desktop widgets: they only go back to their own place. */
const PANEL_KINDS: ReadonlySet<StartSlotKind> = new Set(["apps", "focus"]);
/** Kinds that need more than a place: a group its apps. */
const NOT_IN_START: ReadonlySet<WidgetKind> = new Set(["group"]);

export function isPanelKind(kind: StartSlotKind): kind is "apps" | "focus" {
  return PANEL_KINDS.has(kind);
}

const slot = (id: string, column: number, row: number, cells: Cells, widget: SlotWidget): Slot => ({
  id,
  column,
  row,
  cells,
  widget,
});

const widget = (kind: StartSlotKind, size: WidgetSize, design = ""): SlotWidget => ({ kind, design, size });

/** Widgets around the pinned apps and the focus card. `last`: a battery, or the drives on a PC without one. */
export function widgetSlots(last: WidgetKind): Slot[] {
  return [
    slot("left-top", 1, 1, [4, 2], widget("clock", "medium")),
    slot("left-main", 1, 3, [4, 4], widget("calendar", "large")),
    slot("middle-main", 5, 1, [4, 4], widget("apps", "large")),
    slot("middle-bottom", 5, 5, [4, 2], widget("music", "medium")),
    slot("right-top", 9, 1, [4, 2], widget("weather", "medium")),
    slot("right-middle", 9, 3, [4, 2], widget("system", "medium")),
    slot("focus", 9, 5, [2, 2], widget("focus", "small")),
    slot("corner", 11, 5, [2, 2], widget(last, "small", "ring")),
  ];
}

/** On each side of the picture. */
export function imageSlots(): Slot[] {
  return [
    slot("image-left-top", 1, 1, [4, 2], widget("clock", "medium")),
    slot("image-left-main", 1, 3, [4, 4], widget("calendar", "large")),
    slot("image-right-top", 11, 1, [4, 2], widget("weather", "medium")),
    slot("image-right-middle", 11, 3, [4, 2], widget("music", "medium")),
    slot("image-right-bottom", 11, 5, [4, 2], widget("apps", "medium")),
  ];
}

const sameCells = (left: Cells, right: Cells) => left[0] === right[0] && left[1] === right[1];

/** What can go in a place: its own panel card, if it has one, then every widget drawn for its cells. */
export function choicesFor(place: Pick<Slot, "cells" | "widget">): SlotWidget[] {
  const choices: SlotWidget[] = isPanelKind(place.widget.kind) ? [place.widget] : [];
  for (const [kind, { designs }] of Object.entries(WIDGET_KINDS) as [WidgetKind, (typeof WIDGET_KINDS)[WidgetKind]][]) {
    if (NOT_IN_START.has(kind)) continue;
    for (const design of designs) {
      const fitting = design.sizes.find((option) => sameCells(option.cells, place.cells));
      if (fitting) choices.push({ kind, design: design.id, size: fitting.size });
    }
  }
  return choices;
}

/** The same widget, a design left empty standing for the kind's first. */
export function isSameWidget(left: Pick<SlotWidget, "kind" | "design">, right: Pick<SlotWidget, "kind" | "design">) {
  if (isPanelKind(left.kind) || isPanelKind(right.kind)) return left.kind === right.kind;
  const first = (kind: WidgetKind) => WIDGET_KINDS[kind].designs[0].id;
  return left.kind === right.kind && (left.design || first(left.kind)) === (right.design || first(right.kind));
}

/** What stands in a place: the user's choice when it still fits there, else the default; null: taken away. */
export function widgetIn(slot: Slot, chosen: readonly StartWidget[]): SlotWidget | null {
  const choice = chosen.find(({ slot: id }) => id === slot.id);
  if (!choice) return slot.widget;
  if (choice.hidden) return null;
  return choicesFor(slot).find((option) => isSameWidget(option, choice)) ?? slot.widget;
}

/** The settings after a choice (null: the place is emptied); the default again takes the place out of the list. */
export function choose(chosen: readonly StartWidget[], slot: Slot, widget: SlotWidget | null): StartWidget[] {
  const others = chosen.filter(({ slot: id }) => id !== slot.id);
  if (!widget) return [...others, { slot: slot.id, kind: slot.widget.kind, design: "", hidden: true }];
  if (isSameWidget(widget, slot.widget)) return others;
  return [...others, { slot: slot.id, kind: widget.kind, design: widget.design }];
}

/** The place covering this cell (from 1), if any. */
export function slotAt(slots: readonly Slot[], { column, row }: Place): Slot | undefined {
  return slots.find(
    (slot) =>
      column >= slot.column &&
      column < slot.column + slot.cells[0] &&
      row >= slot.row &&
      row < slot.row + slot.cells[1],
  );
}
