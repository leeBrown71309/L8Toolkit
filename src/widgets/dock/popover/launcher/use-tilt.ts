import { useEffect, useRef } from "react";

import { prefersReducedMotion } from "./launcher-actions";

/** How far a card leans toward the pointer, in degrees. */
const DEFAULT_MAX_TILT = 7;

/**
 * Leans a card toward the pointer, like a pane of glass held in the hand,
 * and moves its glare (`--glare-x` / `--glare-y`) under the pointer.
 *
 * Only the hovered card is touched, its transform written directly once per
 * frame at most: no React state, no style recalculation of other elements.
 * The card's CSS transition carries it back when the pointer leaves.
 */
export function useTilt<T extends HTMLElement>(maxTilt = DEFAULT_MAX_TILT) {
  const ref = useRef<T>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || prefersReducedMotion()) return;
    let frame = 0;
    let bounds: DOMRect | null = null;
    let pointer = { x: 0, y: 0 };

    const apply = () => {
      frame = 0;
      if (!bounds) return;
      const x = (pointer.x - bounds.left) / bounds.width - 0.5;
      const y = (pointer.y - bounds.top) / bounds.height - 0.5;
      const rotateX = (-y * maxTilt).toFixed(2);
      const rotateY = (x * maxTilt).toFixed(2);
      element.style.transform = `perspective(800px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) translateY(-2px)`;
      element.style.setProperty("--glare-x", `${((x + 0.5) * 100).toFixed(1)}%`);
      element.style.setProperty("--glare-y", `${((y + 0.5) * 100).toFixed(1)}%`);
    };
    const enter = () => {
      // Measured once, untilted: the tilt itself would skew later readings.
      bounds = element.getBoundingClientRect();
      element.dataset.tilting = "true";
    };
    const move = (event: PointerEvent) => {
      pointer = { x: event.clientX, y: event.clientY };
      if (!bounds) enter();
      if (!frame) frame = window.requestAnimationFrame(apply);
    };
    const leave = () => {
      window.cancelAnimationFrame(frame);
      frame = 0;
      bounds = null;
      delete element.dataset.tilting;
      element.style.transform = "";
    };

    element.addEventListener("pointerenter", enter);
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerleave", leave);
    return () => {
      window.cancelAnimationFrame(frame);
      element.removeEventListener("pointerenter", enter);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerleave", leave);
    };
  }, [maxTilt]);

  return ref;
}
