/** An icon's place in the dock's row, in CSS px (its layout box, not the dragged one). */
export interface Slot {
  left: number;
  width: number;
}

/**
 * Where the dragged icon would land: the number of other icons its centre
 * has passed, which is its position once it is dropped. Centres that are equal
 * count as passed in the direction of travel: the row's ends are reached with
 * the dragged centre exactly on the last icon's, and must still swap with it.
 */
export function targetIndex(slots: Slot[], from: number, draggedCentre: number): number {
  let passed = 0;
  slots.forEach((slot, index) => {
    if (index === from) return;
    const centre = slot.left + slot.width / 2;
    if (index > from ? centre <= draggedCentre : centre < draggedCentre) passed += 1;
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

/** How close to an icon's centre (a share of its width) the dragged icon's centre must come to group with it. */
export const GROUP_ZONE = 0.3;

/**
 * The icon the dragged one hovers closely enough to join it in a group: the
 * dragged centre within `GROUP_ZONE` of its width around another groupable
 * icon's centre. Null when there is none.
 */
export function groupTargetAt(slots: Slot[], from: number, draggedCentre: number, groupable: boolean[]): number | null {
  for (let index = 0; index < slots.length; index += 1) {
    const slot = slots[index];
    if (index === from || !slot || !groupable[index]) continue;
    if (Math.abs(slot.left + slot.width / 2 - draggedCentre) <= slot.width * GROUP_ZONE) return index;
  }
  return null;
}
