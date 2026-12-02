import { useEffect, useRef, type RefObject } from "react";

import { slotShifts, targetIndex, type Slot } from "./reorder";

/** The pointer must travel this far (CSS px) before a press becomes a drag. */
const DRAG_THRESHOLD = 6;
const ITEM_SELECTOR = "[data-dock-item][data-app-id]";

/**
 * Drag and drop of the app icons, like the Windows taskbar. A press that
 * moves past a small threshold lifts the icon; it follows the pointer along
 * the row while the others step aside, and dropping it asks `onMove` for the
 * new position (the page and Rust apply the same rules, see reorder.ts).
 * Positions go through the `translate` property, which the dock's wave (it
 * uses `transform`) does not touch. A plain click is left alone.
 */
export function useDockReorder(rowRef: RefObject<HTMLElement | null>, onMove: (id: string, to: number) => void): void {
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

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
      if (!first || !last || !own) return;
      const startX = event.clientX;
      const pointerId = event.pointerId;
      let dragging = false;
      let target = from;

      const place = (offset: number) => {
        // The icon stays within the row's apps.
        const dx = Math.min(last.left - own.left, Math.max(first.left - own.left, offset));
        target = targetIndex(slots, from, own.left + own.width / 2 + dx);
        const shifts = slotShifts(slots, from, target);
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
        if (!dragging) return;
        items.forEach((element) => element.style.removeProperty("translate"));
        row.removeAttribute("data-reordering");
        item.removeAttribute("data-dragging");
        // The click that ends the drag must not activate the app.
        const swallow = (clickEvent: Event) => clickEvent.stopPropagation();
        window.addEventListener("click", swallow, { capture: true, once: true });
        window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
        const id = item.dataset.appId;
        if (commit && id && target !== from) onMoveRef.current(id, target);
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
