import { useCallback, useEffect, useRef, type RefObject } from "react";

/** 1 under the pointer, easing to 0 at the edge of the range (smooth, no kink). */
export function magnificationAt(distance: number, range: number): number {
  const ratio = Math.min(1, Math.abs(distance) / range);
  return (Math.cos(ratio * Math.PI) + 1) / 2;
}

/**
 * Grows the icons around the pointer, like a wave. Writes `--mag` (0 to 1)
 * on each `[data-dock-item]` (and on the indicator, under the active one)
 * straight to the DOM: no React render per pointer move, and CSS turns the
 * values into transforms only. Returns a reset for when the pointer leaves
 * without the page noticing.
 */
export function useMagnification(
  rowRef: RefObject<HTMLElement | null>,
  indicatorRef: RefObject<HTMLElement | null>,
  /** How far from the pointer (CSS px) icons still grow: wide for a wave. */
  range: number,
): () => void {
  const pointerRef = useRef<number | null>(null);
  const applyRef = useRef<() => void>(() => undefined);
  const rangeRef = useRef(range);
  rangeRef.current = range;

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    let frame = 0;

    const apply = () => {
      frame = 0;
      const pointerX = pointerRef.current;
      const rowLeft = row.getBoundingClientRect().left;
      let indicatorMagnification = 0;
      for (const item of row.querySelectorAll<HTMLElement>("[data-dock-item]")) {
        // Layout box, not the transformed one: the wave must not feed on itself.
        const center = rowLeft + item.offsetLeft + item.offsetWidth / 2;
        const magnification = pointerX === null ? 0 : magnificationAt(pointerX - center, rangeRef.current);
        item.style.setProperty("--mag", magnification.toFixed(3));
        if (item.dataset.active === "true") indicatorMagnification = magnification;
      }
      indicatorRef.current?.style.setProperty("--mag", indicatorMagnification.toFixed(3));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(apply);
    };
    applyRef.current = schedule;
    const handleMove = (event: PointerEvent) => {
      pointerRef.current = event.clientX;
      schedule();
    };
    const handleLeave = () => {
      pointerRef.current = null;
      schedule();
    };

    row.addEventListener("pointermove", handleMove);
    row.addEventListener("pointerleave", handleLeave);
    return () => {
      cancelAnimationFrame(frame);
      row.removeEventListener("pointermove", handleMove);
      row.removeEventListener("pointerleave", handleLeave);
    };
  }, [rowRef, indicatorRef]);

  return useCallback(() => {
    pointerRef.current = null;
    applyRef.current();
  }, []);
}
