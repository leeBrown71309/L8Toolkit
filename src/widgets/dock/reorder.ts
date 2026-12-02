import type { DockApp } from "../../shared/types";

/** An icon's place in the dock's row, in CSS px (its layout box, not the dragged one). */
export interface Slot {
  left: number;
  width: number;
}

/**
 * Where the dragged icon would land: the number of other icons its centre
 * has passed, which is its position once it is dropped.
 */
export function targetIndex(slots: Slot[], from: number, draggedCentre: number): number {
  let passed = 0;
  slots.forEach((slot, index) => {
    if (index !== from && slot.left + slot.width / 2 < draggedCentre) passed += 1;
  });
  return passed;
}

/**
 * How far each icon steps aside (px, to the left when negative) to make room
 * for the dragged one, which is at index `from` and would land on `target`.
 * Each icon moves into the slot of its neighbour, so uneven gaps (the line
 * between pinned and other apps) stay right.
 */
export function slotShifts(slots: Slot[], from: number, target: number): number[] {
  return slots.map((slot, index) => {
    if (index === from) return 0;
    if (from < target && index > from && index <= target) return (slots[index - 1]?.left ?? slot.left) - slot.left;
    if (target < from && index >= target && index < from) return (slots[index + 1]?.left ?? slot.left) - slot.left;
    return 0;
  });
}

/**
 * The dock's apps once the app `id` is dropped at position `to`: the same
 * rules as Rust's `move_pin`, so the page can show the result before Rust
 * answers. A pinned app stays among the pinned ones; another app dropped among
 * them becomes pinned there; dropped among the others it stays where it was.
 */
export function reorderApps(apps: DockApp[], id: string, to: number): DockApp[] {
  const from = apps.findIndex((app) => app.id === id);
  const moved = apps[from];
  if (!moved) return apps;
  const pinnedCount = apps.filter((app) => app.pinned).length;
  if (moved.pinned) {
    const destination = Math.min(to, pinnedCount - 1);
    if (destination === from) return apps;
    const next = apps.filter((app) => app.id !== id);
    next.splice(destination, 0, moved);
    return next;
  }
  if (to >= pinnedCount) return apps;
  const next = apps.filter((app) => app.id !== id);
  next.splice(to, 0, { ...moved, pinned: true });
  return next;
}
