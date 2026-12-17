/**
 * How widgets come and go. Each one has a "presence" that glides from 0 (gone)
 * to 1 (in place); a transition only says what a card looks like in between.
 * Pure functions, so a motion can be reversed at any moment without a jump.
 */
import type { DesktopTransition } from "../../../shared/types";
import type { Box } from "../layout/grid";

export interface Pose {
  dx: number;
  dy: number;
  scale: number;
  opacity: number;
}

export const IN_PLACE: Pose = { dx: 0, dy: 0, scale: 1, opacity: 1 };

interface Viewport {
  width: number;
  height: number;
}

interface TransitionInfo {
  /** Stiffness of the presence spring (rad/s), coming in and going away. */
  enter: number;
  leave: number;
  /** Delay from one card to the next (ms). */
  stagger: number;
  /** Cards leave and enter in this order, smallest first. */
  order: (box: Box, viewport: Viewport) => number;
  pose: (box: Box, presence: number, viewport: Viewport) => Pose;
}

/** Middle of the folded notch. */
const NOTCH_Y = 12;
/** Room for a card's shadow once it is past the screen's side. */
const OFFSCREEN_MARGIN = 40;

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const lerp = (from: number, to: number, share: number) => from + (to - from) * share;
const centerX = (box: Box) => box.x + box.w / 2;
const centerY = (box: Box) => box.y + box.h / 2;

export const TRANSITIONS: Record<DesktopTransition, TransitionInfo> = {
  notch: {
    enter: 11.5,
    leave: 15,
    stagger: 26,
    order: (box, { width }) => Math.hypot(centerX(box) - width / 2, centerY(box) - NOTCH_Y),
    pose: (box, presence, { width }) => ({
      // Sideways a little ahead of down: the path curves out of the notch.
      dx: (width / 2 - centerX(box)) * (1 - presence) ** 1.25,
      dy: (NOTCH_Y - centerY(box)) * (1 - presence),
      scale: lerp(0.1, 1, presence),
      // Seen only once clear of the notch, never squeezed over it.
      opacity: clamp((presence - 0.1) / 0.22),
    }),
  },
  edges: {
    enter: 12.5,
    leave: 14,
    stagger: 24,
    order: centerY,
    pose: (box, presence, { width }) => {
      const away = centerX(box) < width / 2 ? -(box.x + box.w + OFFSCREEN_MARGIN) : width - box.x + OFFSCREEN_MARGIN;
      return { dx: away * (1 - presence), dy: 0, scale: 1, opacity: 1 };
    },
  },
  cascade: {
    enter: 13,
    leave: 20,
    stagger: 30,
    order: (box) => centerY(box) * 1.4 + centerX(box) * 0.5,
    pose: (_, presence) => ({
      dx: 0,
      dy: 34 * (1 - presence),
      scale: lerp(0.92, 1, presence),
      opacity: clamp(presence * 1.1),
    }),
  },
  fade: {
    enter: 15,
    leave: 22,
    stagger: 0,
    order: () => 0,
    pose: (_, presence) => ({ dx: 0, dy: 0, scale: lerp(0.975, 1, presence), opacity: presence }),
  },
};
