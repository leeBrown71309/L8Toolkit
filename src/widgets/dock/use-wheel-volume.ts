import { useEffect, useRef, useState, type RefObject } from "react";

import { backend, BACKEND_EVENTS } from "../../shared/backend";
import type { VolumeState } from "../../shared/types";
import { useBackendEvent } from "../../shared/use-backend-event";

/** What one notch of a regular mouse wheel scrolls (pixel mode, CSS px). */
const NOTCH_DELTA = 100;
/** A pause this long starts a new gesture: leftovers of the last one are dropped. */
const GESTURE_GAP_MS = 350;
/** The volume bar stays this long after the last notch. */
const SHOW_FOR_MS = 1400;
/** Windows' keyboard step, mirrored from dock/mod.rs to move the bar at once. */
const VOLUME_STEP = 0.02;

export interface VolumeView extends VolumeState {
  visible: boolean;
}

/**
 * The mouse wheel over the dock turns the volume: one step per wheel notch
 * (a touchpad's small deltas add up to notches), up raises it. The bar
 * moves at once with the expected level, then settles on what Windows
 * reports; answers to older notches are ignored. The keyboard's volume keys
 * show the same bar (dock/volume_keys.rs changes the volume, then tells).
 */
export function useWheelVolume(targetRef: RefObject<HTMLElement | null>, enabled: boolean): VolumeView | null {
  const [view, setView] = useState<VolumeView | null>(null);
  const viewRef = useRef<VolumeView | null>(null);
  viewRef.current = view;
  const hideTimerRef = useRef<number | undefined>(undefined);

  const showFor = () => {
    window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(
      () => setView((current) => current && { ...current, visible: false }),
      SHOW_FOR_MS,
    );
  };

  useBackendEvent<VolumeState>(BACKEND_EVENTS.dockKeyVolume, (state) => {
    setView({ ...state, visible: true });
    showFor();
  });

  useEffect(() => () => window.clearTimeout(hideTimerRef.current), []);

  useEffect(() => {
    const target = targetRef.current;
    if (!target || !enabled) return;
    let pending = 0;
    let lastEventAt = 0;
    let latestRequest = 0;

    const handleWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;
      event.preventDefault();
      const now = performance.now();
      if (now - lastEventAt > GESTURE_GAP_MS) pending = 0;
      lastEventAt = now;
      // Line mode (rare on Windows): one line is about a third of a notch.
      pending += event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * (NOTCH_DELTA / 3) : event.deltaY;
      const notches = Math.trunc(pending / NOTCH_DELTA);
      if (notches === 0) return;
      pending -= notches * NOTCH_DELTA;
      // Wheel down (positive delta) lowers the volume.
      const steps = -notches;
      const current = viewRef.current;
      if (current) {
        const level = Math.min(1, Math.max(0, current.level + steps * VOLUME_STEP));
        setView({ level, muted: current.muted && steps < 0, visible: true });
      }
      showFor();
      const request = ++latestRequest;
      backend
        .dockVolume(steps)
        .then((state) => {
          if (request !== latestRequest || !state) return;
          setView((shown) => ({ ...state, visible: shown?.visible ?? true }));
        })
        .catch((error: unknown) => console.error("Cannot change the volume", error));
    };

    target.addEventListener("wheel", handleWheel, { passive: false });
    return () => target.removeEventListener("wheel", handleWheel);
  }, [targetRef, enabled]);

  return view;
}
