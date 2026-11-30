import type { CSSProperties } from "react";

import type { AnimationSpeed, DockAnimation, DockMagnification } from "../../shared/types";

/** Growth (scale added under the pointer) and lift (px) of each magnification level. */
const MAGNIFICATION: Record<DockMagnification, { grow: number; lift: number }> = {
  off: { grow: 0, lift: 0 },
  subtle: { grow: 0.14, lift: 4 },
  medium: { grow: 0.3, lift: 8 },
  strong: { grow: 0.48, lift: 12 },
};

/** Multiplies every duration of the dock's motion. */
const SPEED: Record<AnimationSpeed, number> = {
  slow: 1.45,
  normal: 1,
  fast: 0.65,
};

/** How far from the pointer (CSS px) the wave reaches; without it, only the hovered icon grows. */
export const WAVE_RANGE = 110;
export const NO_WAVE_RANGE = 26;

export const DEFAULT_DOCK_ANIMATION: DockAnimation = {
  magnification: "medium",
  wave: true,
  speed: "normal",
  bounce: true,
  hideDelayMs: 500,
};

/** The dock's animation settings as CSS custom properties, read by dock.css. */
export function dockAnimationStyle(animation: DockAnimation): CSSProperties {
  const { grow, lift } = MAGNIFICATION[animation.magnification];
  return {
    "--grow": String(grow),
    "--lift": `${lift}px`,
    "--speed": String(SPEED[animation.speed]),
    "--dock-ease-in": animation.bounce ? "var(--ease-liquid)" : "var(--ease-drawer)",
  } as CSSProperties;
}
