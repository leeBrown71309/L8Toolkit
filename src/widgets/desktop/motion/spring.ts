/** A value that glides to its target. */
export interface Spring {
  value: number;
  velocity: number;
  target: number;
}

export function createSpring(value: number): Spring {
  return { value, velocity: 0, target: value };
}

/** Puts the value at its place at once. */
export function jumpSpring(spring: Spring, value: number): void {
  spring.value = value;
  spring.target = value;
  spring.velocity = 0;
}

/** Below this speed (in rest distances per second) the value is considered still. */
const REST_SPEED_FACTOR = 10;

/**
 * Advances a critically damped spring: no bounce, and a new target keeps the
 * current speed, so a motion can be reversed anywhere. Exact solution, hence
 * stable after a long frame. Mutates on purpose: hundreds run per frame.
 * Returns whether it is still moving.
 */
export function stepSpring(spring: Spring, stiffness: number, seconds: number, restDistance: number): boolean {
  if (spring.value === spring.target && spring.velocity === 0) return false;
  const distance = spring.value - spring.target;
  const push = (spring.velocity + stiffness * distance) * seconds;
  const decay = Math.exp(-stiffness * seconds);
  spring.value = spring.target + (distance + push) * decay;
  spring.velocity = (spring.velocity - stiffness * push) * decay;
  const still =
    Math.abs(spring.value - spring.target) < restDistance &&
    Math.abs(spring.velocity) < restDistance * REST_SPEED_FACTOR;
  if (still) jumpSpring(spring, spring.target);
  return !still;
}
