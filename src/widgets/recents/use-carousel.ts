import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";

import { cardPose, createWheelSteps, SPREAD_PX, stepSpring, type Spring } from "./carousel-motion";

/** The veil that dims a card, found inside each card element. */
const SHADE_SELECTOR = ".recent-card__shade, [data-carousel-shade]";
/** Opening the tab fans the cards out from this share of their distance. */
const FAN_START = 0.55;
const EXIT_MS = 180;
const EXIT_EASING = "cubic-bezier(0.23, 1, 0.32, 1)";
/** `deltaMode` in lines (rare on Windows): about a third of a notch each. */
const WHEEL_LINE_PX = 33;

interface CarouselCard {
  element: HTMLElement;
  shade: HTMLElement | null;
  spring: Spring;
  target: number;
  spread: number;
}

interface CarouselOptions {
  /** Ids of the cards, in order. */
  ids: string[];
  selected: number;
  isActive: boolean;
  onStep: (step: number) => void;
  /** Where the cards pile up, for cards of another width than the Recents' (px). */
  spread?: number;
}

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Places the cards of `stage` around the selected one and glides them there.
 *
 * One spring per card, written straight to the elements outside React: a step
 * taken mid-glide keeps the speed, and a card that changes rank (pinned,
 * copied again) travels to its new place like the others.
 *
 * Returns the function that gives each card's ref.
 */
export function useCarousel(
  stage: RefObject<HTMLDivElement | null>,
  { ids, selected, isActive, onStep, spread = SPREAD_PX }: CarouselOptions,
): (id: string) => (element: HTMLElement | null) => void {
  const elements = useRef(new Map<string, HTMLElement>());
  const cards = useRef(new Map<string, CarouselCard>());
  const frame = useRef(0);
  const lastFrameAt = useRef(0);

  const animate = useCallback(() => {
    if (prefersReducedMotion()) {
      for (const card of cards.current.values()) {
        card.spring = { value: card.target, velocity: 0 };
        paint(card);
      }
      return;
    }
    if (frame.current !== 0) return;
    lastFrameAt.current = performance.now();
    const tick = (now: number) => {
      // Real time, however long the frame: a busy PC drops frames, it does not slow the glide.
      const seconds = Math.max(0, now - lastFrameAt.current) / 1000;
      lastFrameAt.current = now;
      let moving = false;
      for (const card of cards.current.values()) {
        if (card.spring.value === card.target && card.spring.velocity === 0) continue;
        card.spring = stepSpring(card.spring, card.target, seconds);
        paint(card);
        moving = true;
      }
      frame.current = moving ? requestAnimationFrame(tick) : 0;
    };
    frame.current = requestAnimationFrame(tick);
  }, []);

  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    },
    [],
  );

  const order = ids.join("\n");
  // Before the paint: a new card must never flash at the centre.
  useLayoutEffect(() => {
    const known = cards.current;
    ids.forEach((id, index) => {
      const element = elements.current.get(id);
      if (!element) return;
      const target = index - selected;
      const card = known.get(id);
      if (card?.element === element) {
        card.target = target;
        return;
      }
      const added = {
        element,
        shade: element.querySelector<HTMLElement>(SHADE_SELECTOR),
        spring: { value: target, velocity: 0 },
        target,
        spread,
      };
      known.set(id, added);
      paint(added);
    });
    for (const [id, card] of known) {
      if (ids.includes(id)) continue;
      known.delete(id);
      if (stage.current) playExit(stage.current, card.element);
    }
    animate();
    // `order` stands for `ids`, a new array at each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, selected, animate, stage]);

  useLayoutEffect(() => {
    if (!isActive) return;
    for (const card of cards.current.values()) {
      card.spring = { value: card.target * FAN_START, velocity: 0 };
      paint(card);
    }
    animate();
  }, [isActive, animate]);

  const latestStep = useRef(onStep);
  latestStep.current = onStep;
  const hasCards = ids.length > 0;
  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const stepsAfter = createWheelSteps();
    const handleWheel = (event: WheelEvent) => {
      // Ctrl + wheel is a zoom (or a pinch on a touchpad).
      if (event.ctrlKey) return;
      event.preventDefault();
      const delta = Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
      const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? delta * WHEEL_LINE_PX : delta;
      const step = stepsAfter(pixels, event.timeStamp);
      if (step !== 0) latestStep.current(step);
    };
    // Native listener: React's wheel events are passive.
    element.addEventListener("wheel", handleWheel, { passive: false });
    return () => element.removeEventListener("wheel", handleWheel);
  }, [stage, hasCards]);

  return useCallback(
    (id: string) => (element: HTMLElement | null) => {
      if (element) elements.current.set(id, element);
      else elements.current.delete(id);
    },
    [],
  );
}

function paint({ element, shade, spring, spread }: CarouselCard): void {
  const pose = cardPose(spring.value, spread);
  element.style.transform = `translateX(${pose.x.toFixed(2)}px) scale(${pose.scale.toFixed(4)})`;
  element.style.opacity = pose.opacity.toFixed(3);
  element.style.zIndex = String(pose.layer);
  // Also takes the cards nobody sees away from the mouse.
  element.style.visibility = pose.opacity === 0 ? "hidden" : "";
  if (shade) shade.style.opacity = pose.shade.toFixed(3);
}

/** React has already removed the card: a lifeless copy of it fades away in its place. */
function playExit(stage: HTMLElement, element: HTMLElement): void {
  if (prefersReducedMotion() || element.style.visibility === "hidden") return;
  const ghost = element.cloneNode(true) as HTMLElement;
  ghost.removeAttribute("id");
  ghost.removeAttribute("role");
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  ghost.dataset.leaving = "true";
  stage.append(ghost);
  const { transform, opacity } = ghost.style;
  const animation = ghost.animate(
    [
      { transform, opacity },
      { transform: `${transform} translateY(10px) scale(0.9)`, opacity: 0 },
    ],
    { duration: EXIT_MS, easing: EXIT_EASING, fill: "forwards" },
  );
  const dispose = () => ghost.remove();
  animation.finished.then(dispose, dispose);
}
