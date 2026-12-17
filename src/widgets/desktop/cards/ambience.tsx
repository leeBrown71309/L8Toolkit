import { useEffect, useRef } from "react";

import "./ambience.css";

/** One per light; each has its own color in the styles. */
const LIGHTS = [0, 1, 2];
const SHORTEST_DRIFT_MS = 6_000;
const LONGEST_DRIFT_MS = 12_000;

const between = (low: number, high: number) => low + Math.random() * (high - low);

/** Somewhere in the card, or partly out of it. Percentages of the light's own size. */
function anywhere(): Keyframe {
  const place = `translate(${between(-45, 75).toFixed(1)}%, ${between(-50, 50).toFixed(1)}%)`;
  return { transform: `${place} scale(${between(0.8, 1.35).toFixed(2)})`, opacity: between(0.45, 1).toFixed(2) };
}

/**
 * Soft lights in the cover's colors that wander behind a card, never twice
 * the same way. They rest with the music, and when less motion is wanted.
 */
export function Ambience({ playing }: { playing: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const drifts = useRef(new Map<Element, Animation>());
  const playingRef = useRef(playing);

  useEffect(() => {
    const root = rootRef.current;
    const running = drifts.current;
    // The gallery shows many cards at once: their lights stay still.
    const still = root?.closest(".gallery-card") || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!root || still) return;
    const drift = (light: HTMLElement, from: Keyframe) => {
      const to = anywhere();
      // Only transform and opacity: the graphics card does it all.
      const animation = light.animate([from, to], {
        duration: between(SHORTEST_DRIFT_MS, LONGEST_DRIFT_MS),
        easing: "ease-in-out",
        fill: "forwards",
      });
      if (!playingRef.current) animation.pause();
      const previous = running.get(light);
      running.set(light, animation);
      previous?.cancel();
      animation.onfinish = () => drift(light, to);
    };
    for (const light of root.children) drift(light as HTMLElement, anywhere());
    return () => {
      for (const animation of running.values()) {
        animation.onfinish = null;
        animation.cancel();
      }
      running.clear();
    };
  }, []);

  useEffect(() => {
    playingRef.current = playing;
    for (const animation of drifts.current.values()) {
      if (playing) animation.play();
      else animation.pause();
    }
  }, [playing]);

  return (
    <div ref={rootRef} className="desk-ambience" aria-hidden="true">
      {LIGHTS.map((light) => (
        <i key={light} />
      ))}
    </div>
  );
}
