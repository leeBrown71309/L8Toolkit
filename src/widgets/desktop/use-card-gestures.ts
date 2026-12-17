import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";

import type { DesktopWidget, GroupItem, WidgetSize } from "../../shared/types";
import {
  boxAt,
  CELL,
  GAP,
  isFree,
  nearestFree,
  PITCH,
  type Box,
  type Grid,
  type Placed,
  type Spot,
} from "./layout/grid";
import { designOf, type Cells } from "./layout/widget-kinds";
import type { CardStage } from "./motion/card-stage";

/** A press that moves less than this is a click. */
const DRAG_THRESHOLD_PX = 6;
/** Past its last size a card follows the pointer this much: it resists, without a wall. */
const RESISTANCE = 0.18;
const TILE: Cells = [1, 1];
/** Half of the icon carried under the pointer. */
const CARRIED_HALF_PX = 23;

/** What the gestures read while they run, always current. */
export interface GestureScene {
  grid: Grid;
  widgets: readonly DesktopWidget[];
  placed: readonly Placed[];
  locked: boolean;
  editing: boolean;
  /** The unfolded group. */
  openId: string | null;
}

export interface GestureActions {
  /** A card was put down on a spot of the grid. */
  onMove: (id: string, spot: Spot) => void;
  onResize: (id: string, size: WidgetSize, spot: Spot) => void;
  onClick: (id: string) => void;
  onOpenItem: (id: string, item: GroupItem) => void;
  /** An item dropped on another group, or (`to` null) on a free spot of the desktop. */
  onMoveItem: (from: string, item: GroupItem, to: string | null, spot: Spot | null) => void;
  /** A drag started: what is open folds. */
  onDragStart: (id: string) => void;
}

/** What the gestures show on the page. */
export interface GestureView {
  /** The spot a card would take. */
  ghost: Box | null;
  /** A card is being moved or resized: the grid shows. */
  arranging: boolean;
  heldId: string | null;
  resizingId: string | null;
  carried: { groupId: string; item: GroupItem } | null;
  /** The group an item would join. */
  targetId: string | null;
}

const IDLE: GestureView = {
  ghost: null,
  arranging: false,
  heldId: null,
  resizingId: null,
  carried: null,
  targetId: null,
};

/** Follows one pointer until it is released, wherever it goes. */
function track(pointerId: number, onMove: (event: PointerEvent) => void, onEnd: (event: PointerEvent) => void): void {
  const move = (event: PointerEvent) => {
    if (event.pointerId === pointerId) onMove(event);
  };
  const end = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
    onEnd(event);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
}

function sameBox(left: Box | null, right: Box | null): boolean {
  if (!left || !right) return left === right;
  return left.x === right.x && left.y === right.y && left.w === right.w && left.h === right.h;
}

function resist(value: number, low: number, high: number): number {
  if (value > high) return high + (value - high) * RESISTANCE;
  return value < low ? low - (low - value) * RESISTANCE : value;
}

/** A locked card stays put even while the layout is being arranged; the whole layout's lock does not. */
const isStill = (widget: DesktopWidget, { locked, editing }: GestureScene) => widget.locked || (locked && !editing);

/** What a locked group holds does not change by a drop either. */
const takesItems = ({ kind, locked }: DesktopWidget) => kind === "group" && !locked;

/** Moving and resizing cards, and carrying an app from a group to another place. */
export function useCardGestures(
  stage: CardStage,
  scene: RefObject<GestureScene>,
  actions: RefObject<GestureActions>,
  carriedRef: RefObject<HTMLDivElement | null>,
) {
  const [view, setView] = useState<GestureView>(IDLE);
  /** The card whose place follows the pointer: React must not send it home meanwhile. */
  const drivenId = useRef<string | null>(null);

  const show = useCallback((patch: Partial<GestureView>) => {
    setView((current) => {
      const next = { ...current, ...patch };
      if (patch.ghost !== undefined && sameBox(current.ghost, patch.ghost)) next.ghost = current.ghost;
      const changed = (Object.keys(next) as (keyof GestureView)[]).some((key) => next[key] !== current[key]);
      return changed ? next : current;
    });
  }, []);

  const startMove = (widget: DesktopWidget, event: PointerEvent) => {
    const start = stage.boxNow(widget.id);
    if (!start) return;
    const offset = { x: event.clientX - start.x, y: event.clientY - start.y };
    let dragging = false;
    let spot: Spot | null = null;
    track(
      event.pointerId,
      (move) => {
        const { grid, placed, openId } = scene.current;
        if (!dragging) {
          const travelled = Math.hypot(move.clientX - event.clientX, move.clientY - event.clientY);
          if (travelled < DRAG_THRESHOLD_PX || openId === widget.id || isStill(widget, scene.current)) return;
          dragging = true;
          drivenId.current = widget.id;
          actions.current.onDragStart(widget.id);
          stage.hold(widget.id, "held");
          show({ heldId: widget.id, arranging: true });
        }
        const home = placed.find(({ id }) => id === widget.id);
        if (!home) return;
        const at = { x: move.clientX - offset.x, y: move.clientY - offset.y };
        stage.moveTo(widget.id, { ...boxAt(grid, home, home.cells), ...at });
        spot = nearestFree(grid, placed, at, home.cells, widget.id);
        show({ ghost: spot && boxAt(grid, spot, home.cells) });
      },
      () => {
        if (!dragging) {
          if (!scene.current.editing) actions.current.onClick(widget.id);
          return;
        }
        drivenId.current = null;
        stage.hold(widget.id, "none");
        show(IDLE);
        const { grid, placed } = scene.current;
        const home = placed.find(({ id }) => id === widget.id);
        const landing = spot ?? home;
        // Also when it lands where it was: React then has nothing to say.
        if (home && landing) stage.moveTo(widget.id, boxAt(grid, landing, home.cells));
        if (spot) actions.current.onMove(widget.id, spot);
      },
    );
  };

  const startResize = (widget: DesktopWidget, event: PointerEvent) => {
    const start = stage.boxNow(widget.id);
    const home = scene.current.placed.find(({ id }) => id === widget.id);
    if (!start || !home) return;
    const { sizes } = designOf(widget);
    const lengthOf = (cells: number) => cells * PITCH - GAP;
    const widths = sizes.map(({ cells }) => lengthOf(cells[0]));
    const heights = sizes.map(({ cells }) => lengthOf(cells[1]));
    let { size } = widget;
    drivenId.current = widget.id;
    stage.hold(widget.id, "resizing");
    actions.current.onDragStart(widget.id);
    show({ heldId: widget.id, resizingId: widget.id, arranging: true });
    track(
      event.pointerId,
      (move) => {
        const { grid, placed } = scene.current;
        const w = resist(start.w + move.clientX - event.clientX, Math.min(...widths), Math.max(...widths));
        const h = resist(start.h + move.clientY - event.clientY, Math.min(...heights), Math.max(...heights));
        stage.moveTo(widget.id, { ...boxAt(grid, home, home.cells), w, h });
        const distanceTo = (box: Box) => Math.hypot(box.w - w, box.h - h);
        // The size nearest to what the pointer draws, among those that fit here.
        const fitting = sizes
          .filter(({ cells }) => isFree(grid, placed, home, cells, widget.id))
          .map((option) => ({ ...option, box: boxAt(grid, home, option.cells) }))
          .sort((left, right) => distanceTo(left.box) - distanceTo(right.box));
        const best = fitting[0];
        if (!best) return;
        show({ ghost: best.box });
        if (best.size !== size) {
          size = best.size;
          actions.current.onResize(widget.id, size, home);
        }
      },
      () => {
        drivenId.current = null;
        stage.hold(widget.id, "none");
        show(IDLE);
        const { grid } = scene.current;
        const cells = sizes.find((option) => option.size === size)?.cells ?? home.cells;
        stage.moveTo(widget.id, boxAt(grid, home, cells));
      },
    );
  };

  const startItem = (widget: DesktopWidget, item: GroupItem, event: PointerEvent) => {
    let dragging = false;
    let target: string | null = null;
    let spot: Spot | null = null;
    track(
      event.pointerId,
      (move) => {
        const { grid, widgets, placed } = scene.current;
        if (!dragging) {
          const travelled = Math.hypot(move.clientX - event.clientX, move.clientY - event.clientY);
          if (travelled < DRAG_THRESHOLD_PX || isStill(widget, scene.current)) return;
          dragging = true;
          show({ carried: { groupId: widget.id, item }, arranging: true });
        }
        if (carriedRef.current) {
          const { style } = carriedRef.current;
          style.transform = `translate(${move.clientX - CARRIED_HALF_PX}px, ${move.clientY - CARRIED_HALF_PX}px)`;
        }
        const under = document.elementFromPoint(move.clientX, move.clientY)?.closest<HTMLElement>("[data-card]");
        target = under?.dataset.card ?? null;
        const joins = target !== widget.id && widgets.some((other) => other.id === target && takesItems(other));
        const corner = { x: move.clientX - CELL / 2, y: move.clientY - CELL / 2 };
        spot = target ? null : nearestFree(grid, placed, corner, TILE);
        show({ targetId: joins ? target : null, ghost: spot && boxAt(grid, spot, TILE) });
      },
      () => {
        if (!dragging) {
          if (!scene.current.editing) actions.current.onOpenItem(widget.id, item);
          return;
        }
        show(IDLE);
        const joins = scene.current.widgets.some((other) => other.id === target && takesItems(other));
        if (target === null && spot) actions.current.onMoveItem(widget.id, item, null, spot);
        else if (target !== widget.id && joins) actions.current.onMoveItem(widget.id, item, target, null);
      },
    );
  };

  const onPointerDown = (widget: DesktopWidget, event: ReactPointerEvent<HTMLElement>) => {
    const origin = event.target as HTMLElement;
    if (event.button !== 0 || origin.closest("[data-edge]")) return;
    const { editing } = scene.current;
    if (origin.closest("[data-grip]")) {
      if (!isStill(widget, scene.current)) startResize(widget, event.nativeEvent);
      return;
    }
    const itemTarget = origin.closest<HTMLElement>("[data-app]")?.dataset.app;
    const item = widget.items.find(({ target }) => target === itemTarget);
    if (item && !editing) return startItem(widget, item, event.nativeEvent);
    // The card's own controls (play, seek, next month) keep their press.
    if (origin.closest("button, [role='slider']") && !editing) return;
    startMove(widget, event.nativeEvent);
  };

  return { view, drivenId, onPointerDown };
}
