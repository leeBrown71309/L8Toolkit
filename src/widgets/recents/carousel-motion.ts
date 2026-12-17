/**
 * The maths of the Recents carousel, apart from the DOM so it can be tested.
 * An "offset" is a card's distance to the centre, counted in cards: 0 is the
 * card in front, -1 its left neighbour, 2.4 a card gliding by on the right.
 */

/** Each step away from the centre halves what is left of the way to the edge. */
const FALLOFF = 0.5;
/** Where the cards pile up, far from the centre (px). Fits half of the Recents panel (notch-sizes.ts). */
export const SPREAD_PX = 256;
/** Size of the cards at the pile. Cards are never drawn above 1, which would blur them. */
const FAR_SCALE = 0.34;
/** How much of the notch's own color covers the cards at the pile. */
const FAR_SHADE = 0.7;
/** Cards shown on each side; the next one fades out. */
const VISIBLE_PER_SIDE = 3;
const FRONT_LAYER = 100;

export interface CardPose {
  x: number;
  scale: number;
  /** Opacity of the veil that dims the card. */
  shade: number;
  opacity: number;
  layer: number;
}

export function cardPose(offset: number, spread = SPREAD_PX): CardPose {
  const distance = Math.abs(offset);
  const nearness = FALLOFF ** distance;
  return {
    x: Math.sign(offset) * spread * (1 - nearness),
    scale: FAR_SCALE + (1 - FAR_SCALE) * nearness,
    shade: FAR_SHADE * (1 - nearness),
    opacity: Math.min(1, Math.max(0, VISIBLE_PER_SIDE + 1 - distance)),
    layer: Math.max(0, FRONT_LAYER - Math.round(distance * 10)),
  };
}

export interface Spring {
  value: number;
  velocity: number;
}

/** Angular frequency (rad/s): most of the way in about 200 ms. */
const STIFFNESS = 15;
const REST_DISTANCE = 0.001;
const REST_VELOCITY = 0.01;

/**
 * Moves a critically damped spring by `seconds`: no bounce, and a new target
 * keeps the current speed, so fast steps melt into one glide. Exact solution,
 * hence stable after a long frame.
 */
export function stepSpring({ value, velocity }: Spring, target: number, seconds: number): Spring {
  const distance = value - target;
  const push = (velocity + STIFFNESS * distance) * seconds;
  const decay = Math.exp(-STIFFNESS * seconds);
  const next = { value: target + (distance + push) * decay, velocity: (velocity - STIFFNESS * push) * decay };
  const atRest = Math.abs(next.value - target) < REST_DISTANCE && Math.abs(next.velocity) < REST_VELOCITY;
  return atRest ? { value: target, velocity: 0 } : next;
}

/** Wheel travel for one card (px). Under one mouse notch on every screen scale. */
const WHEEL_STEP_PX = 60;
/** A hard flick on a touchpad must not run through the whole list. */
const WHEEL_STEP_GAP_MS = 60;
/** A pause this long starts a new gesture: leftovers of the last one are dropped. */
const WHEEL_GESTURE_GAP_MS = 350;

/**
 * Turns wheel travel into steps of -1, 0 or 1 card: one per notch of a mouse
 * wheel, whatever its size, and one every few pixels on a touchpad.
 */
export function createWheelSteps(): (delta: number, at: number) => number {
  let travel = 0;
  let lastEventAt = Number.NEGATIVE_INFINITY;
  let lastStepAt = Number.NEGATIVE_INFINITY;
  return (delta, at) => {
    if (at - lastEventAt > WHEEL_GESTURE_GAP_MS || travel * delta < 0) travel = 0;
    lastEventAt = at;
    travel += delta;
    if (Math.abs(travel) < WHEEL_STEP_PX) return 0;
    const step = Math.sign(travel);
    travel = 0;
    if (at - lastStepAt < WHEEL_STEP_GAP_MS) return 0;
    lastStepAt = at;
    return step;
  };
}
