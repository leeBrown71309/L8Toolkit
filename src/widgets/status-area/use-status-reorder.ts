import { useEffect, useRef, type RefObject } from "react";

import type { StatusItem } from "../../shared/types";
import { targetIndex, type Slot } from "../dock/reorder";
import { dragShifts } from "./status-order";

/** The pointer must travel this far (CSS px) before a press becomes a drag. */
const DRAG_THRESHOLD = 6;
const ITEM_SELECTOR = "[data-status-item]";

export interface StatusReorderHandlers {
  /** The item `key` was dropped at position `to` among the drawn items. */
  onMove: (key: StatusItem, to: number) => void;
  /** A drag began: whatever hovering opened (the tongue) can fold. */
  onStart: () => void;
  /** The drag ended, dropped or cancelled. */
  onEnd: () => void;
}

/**
 * Drag and drop of the items on the status area's pill, as for the dock's
 * apps: a press that moves past a small threshold lifts the item, it follows
 * the pointer along the pill while the others step aside, and dropping it asks
 * `onMove` for the new place. Positions go through the `translate` property, so
 * the layout (and the pill's shape) does not move until the order is saved.
 * A plain click is left alone: it opens the item's panel.
 */
export function useStatusReorder(rowRef: RefObject<HTMLElement | null>, handlers: StatusReorderHandlers): void {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;

    const handleDown = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary) return;
      const item = (event.target as Element | null)?.closest<HTMLElement>(ITEM_SELECTOR);
      if (!item || !row.contains(item)) return;
      const items = [...row.querySelectorAll<HTMLElement>(ITEM_SELECTOR)];
      const from = items.indexOf(item);
      if (from < 0 || items.length < 2) return;

      const slots: Slot[] = items.map((element) => ({ left: element.offsetLeft, width: element.offsetWidth }));
      const first = slots[0];
      const last = slots[slots.length - 1];
      const own = slots[from];
      const key = item.dataset.statusItem as StatusItem | undefined;
      if (!first || !last || !own || !key) return;
      const startX = event.clientX;
      const pointerId = event.pointerId;
      let dragging = false;
      let target = from;

      const place = (offset: number) => {
        // The item stays within the pill.
        const dx = Math.min(last.left + last.width - own.left - own.width, Math.max(first.left - own.left, offset));
        target = targetIndex(slots, from, own.left + own.width / 2 + dx);
        const shifts = dragShifts(slots, from, target);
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
          handlersRef.current.onStart();
          try {
            // The other items get no hover while one is carried.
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
        if (!dragging) return;
        items.forEach((element) => element.style.removeProperty("translate"));
        row.removeAttribute("data-reordering");
        item.removeAttribute("data-dragging");
        handlersRef.current.onEnd();
        // The click that ends the drag must not open the item's panel.
        const swallow = (clickEvent: Event) => clickEvent.stopPropagation();
        window.addEventListener("click", swallow, { capture: true, once: true });
        window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
        if (commit && target !== from) handlersRef.current.onMove(key, target);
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
