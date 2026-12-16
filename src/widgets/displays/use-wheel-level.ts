import { useEffect, useRef, type RefObject } from "react";

import { createWheelLevel } from "./wheel-level";

/**
 * The mouse wheel anywhere over `area` changes `value` (0 to 100). Without an
 * area, the wheel keeps scrolling the page.
 */
export function useWheelLevel(
  area: RefObject<HTMLElement | null> | undefined,
  value: number,
  onChange: (value: number) => void,
): void {
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };

  useEffect(() => {
    const element = area?.current;
    if (!element) return;
    const levelAfter = createWheelLevel();
    const handleWheel = (event: WheelEvent) => {
      // Ctrl + wheel is a zoom (or a pinch on a touchpad), sideways is not ours.
      if (event.ctrlKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      const { value: current, onChange: change } = latest.current;
      const next = levelAfter(current, {
        deltaY: event.deltaY,
        inLines: event.deltaMode === WheelEvent.DOM_DELTA_LINE,
        at: event.timeStamp,
      });
      if (next === current) return;
      // Two notches may come before the next render.
      latest.current = { value: next, onChange: change };
      change(next);
    };
    // Not passive, unlike React's onWheel: nothing else may scroll meanwhile.
    element.addEventListener("wheel", handleWheel, { passive: false });
    return () => element.removeEventListener("wheel", handleWheel);
  }, [area]);
}
