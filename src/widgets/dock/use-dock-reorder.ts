import { useEffect, useRef, type RefObject } from "react";

import { groupTargetAt, slotShifts, targetIndex, type Slot } from "./reorder";
import { isGroupKey } from "./row";

/** The pointer must travel this far (CSS px) before a press becomes a drag. */
const DRAG_THRESHOLD = 6;
/** Resting this long on another icon makes the two a group, as on a phone's home screen. */
const GROUP_DWELL_MS = 380;
const ITEM_SELECTOR = "[data-dock-item][data-reorder-key]";

export interface ReorderHandlers {
  /** The item `key` was dropped at position `to` of the row. */
  onMove: (key: string, to: number) => void;
  /** The app `source` was dropped on the icon `target` (an app, or a group's key). */
  onGroup: (source: string, target: string) => void;
}

/**
 * Drag and drop of the app icons, like the Windows taskbar. A press that
 * moves past a small threshold lifts the icon; it follows the pointer along
 * the row while the others step aside, and dropping it asks `onMove` for the
 * new position (the page and Rust apply the same rules, see row.ts). Resting
 * on top of another app or group lights it: dropping then puts the two in a
 * group (`onGroup`). Positions go through the `translate` property, which the
 * dock's wave (it uses `transform`) does not touch. A plain click is left alone.
 */
export function useDockReorder(rowRef: RefObject<HTMLElement | null>, handlers: ReorderHandlers): void {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;

    const handleDown = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary) return;
      const item = (event.target as Element | null)?.closest<HTMLElement>(ITEM_SELECTOR);
      if (!item || !row.contains(item)) return;
      // Apps and stacks each keep to their own part of the row.
      const zone = item.dataset.reorderZone ?? "apps";
      const items = [...row.querySelectorAll<HTMLElement>(`${ITEM_SELECTOR}[data-reorder-zone="${zone}"]`)];
      const from = items.indexOf(item);
      if (from < 0 || items.length < 2) return;

      const slots: Slot[] = items.map((element) => ({ left: element.offsetLeft, width: element.offsetWidth }));
      const groupable = items.map((element) => element.dataset.groupable === "true");
      const first = slots[0];
      const last = slots[slots.length - 1];
      const own = slots[from];
      const sourceKey = item.dataset.reorderKey;
      if (!first || !last || !own || !sourceKey) return;
      // A group cannot be put in another one; an app can.
      const canGroup = !isGroupKey(sourceKey) && !sourceKey.startsWith("stackgroup:");
      const startX = event.clientX;
      const pointerId = event.pointerId;
      let dragging = false;
      let target = from;
      /** The icon being hovered closely, and the one that has been long enough to group with. */
      let candidate: number | null = null;
      let groupWith: number | null = null;
      let dwellTimer: number | undefined;

      const clearGroupTarget = () => {
        if (groupWith !== null) items[groupWith]?.removeAttribute("data-group-target");
        groupWith = null;
        row.removeAttribute("data-grouping");
      };

      const place = (offset: number) => {
        // The icon stays within the row's apps.
        const dx = Math.min(last.left - own.left, Math.max(first.left - own.left, offset));
        const centre = own.left + own.width / 2 + dx;
        const hovered = canGroup ? groupTargetAt(slots, from, centre, groupable) : null;
        if (hovered !== candidate) {
          window.clearTimeout(dwellTimer);
          clearGroupTarget();
          candidate = hovered;
          if (hovered !== null) {
            dwellTimer = window.setTimeout(() => {
              groupWith = hovered;
              items[hovered]?.setAttribute("data-group-target", "true");
              row.dataset.grouping = "true";
              place(offset);
            }, GROUP_DWELL_MS);
          }
        }
        // Lit for grouping: the others hold still, the order is not changing.
        target = groupWith === null ? targetIndex(slots, from, centre) : from;
        const shifts = groupWith === null ? slotShifts(slots, from, target) : slots.map(() => 0);
        items.forEach((element, index) => {
          element.style.translate = index === from ? `${dx}px 0` : `${shifts[index] ?? 0}px 0`;
        });
      };

      const handleMove = (moveEvent: PointerEvent) => {
        const offset = moveEvent.clientX - startX;
        if (!dragging) {
          if (Math.abs(offset) < DRAG_THRESHOLD) return;
          dragging = true;
          row.dataset.reordering = "true";
          item.dataset.dragging = "true";
          try {
            // The other icons get no hover (previews) while one is carried.
            item.setPointerCapture(pointerId);
          } catch {
            // The press may already be over; the window listeners still finish it.
          }
        }
        place(offset);
      };

      const finish = (commit: boolean) => {
        window.removeEventListener("pointermove", handleMove);
        window.removeEventListener("pointerup", handleUp);
        window.removeEventListener("pointercancel", handleCancel);
        window.clearTimeout(dwellTimer);
        if (!dragging) return;
        const groupKey = groupWith === null ? null : (items[groupWith]?.dataset.reorderKey ?? null);
        clearGroupTarget();
        items.forEach((element) => element.style.removeProperty("translate"));
        row.removeAttribute("data-reordering");
        item.removeAttribute("data-dragging");
        // The click that ends the drag must not activate the app.
        const swallow = (clickEvent: Event) => clickEvent.stopPropagation();
        window.addEventListener("click", swallow, { capture: true, once: true });
        window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
        if (!commit) return;
        if (groupKey) handlersRef.current.onGroup(sourceKey, groupKey);
        else if (target !== from) handlersRef.current.onMove(sourceKey, target);
      };
      const handleUp = () => finish(true);
      const handleCancel = () => finish(false);

      window.addEventListener("pointermove", handleMove);
      window.addEventListener("pointerup", handleUp);
      window.addEventListener("pointercancel", handleCancel);
    };

    row.addEventListener("pointerdown", handleDown);
    return () => row.removeEventListener("pointerdown", handleDown);
  }, [rowRef]);
}
