import type { StatusItem } from "../../shared/types";
import type { Slot } from "../dock/reorder";

/**
 * The saved items once the drawn item `key` is dropped at position `to` among
 * the drawn ones. Items that are saved but not drawn (no battery on a desktop
 * PC) keep their own places: only the drawn ones swap around them. Null when
 * nothing changes.
 */
export function reorderShown(saved: StatusItem[], drawn: StatusItem[], key: StatusItem, to: number): StatusItem[] | null {
  const from = drawn.indexOf(key);
  if (from < 0) return null;
  const destination = Math.max(0, Math.min(to, drawn.length - 1));
  if (destination === from) return null;
  const next = drawn.filter((item) => item !== key);
  next.splice(destination, 0, key);
  let taken = 0;
  return saved.map((item) => (drawn.includes(item) ? (next[taken++] ?? item) : item));
}

/**
 * How far each item steps aside (px, to the left when negative) to make room
 * for the dragged one at `from`, which would land on `target`. The items are
 * not all as wide (the clock, the tray): each passed item moves by the dragged
 * item's own width plus the gap, so the row ends up with no hole and no overlap.
 */
export function dragShifts(slots: Slot[], from: number, target: number): number[] {
  const own = slots[from];
  const first = slots[0];
  const second = slots[1];
  if (!own || !first || !second) return slots.map(() => 0);
  const step = own.width + (second.left - (first.left + first.width));
  return slots.map((_, index) => {
    if (index === from) return 0;
    if (from < target && index > from && index <= target) return -step;
    if (target < from && index >= target && index < from) return step;
    return 0;
  });
}
