import { useEffect, type RefObject } from "react";

import { backend } from "../../shared/backend";

/** What one notch of a regular mouse wheel scrolls (pixel mode, CSS px). */
const NOTCH_DELTA = 100;
/** A pause this long starts a new gesture: leftovers of the last one are dropped. */
const GESTURE_GAP_MS = 350;

/**
 * The mouse wheel over the dock turns the volume: one of Windows' volume
 * steps per wheel notch (a touchpad's small deltas add up to notches).
 * Up raises it, down lowers it.
 */
export function useWheelVolume(targetRef: RefObject<HTMLElement | null>, enabled: boolean): void {
  useEffect(() => {
    const target = targetRef.current;
    if (!target || !enabled) return;
    let pending = 0;
    let lastEventAt = 0;

    const handleWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;
      event.preventDefault();
      const now = performance.now();
      if (now - lastEventAt > GESTURE_GAP_MS) pending = 0;
      lastEventAt = now;
      // Line mode (rare on Windows): one line is about a third of a notch.
      const delta = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * (NOTCH_DELTA / 3) : event.deltaY;
      pending += delta;
      const notches = Math.trunc(pending / NOTCH_DELTA);
      if (notches === 0) return;
      pending -= notches * NOTCH_DELTA;
      // Wheel down (positive delta) lowers the volume.
      backend.dockVolume(-notches).catch((error: unknown) => console.error("Cannot change the volume", error));
    };

    target.addEventListener("wheel", handleWheel, { passive: false });
    return () => target.removeEventListener("wheel", handleWheel);
  }, [targetRef, enabled]);
}
