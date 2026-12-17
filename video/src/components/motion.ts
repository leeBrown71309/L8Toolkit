import { Easing, interpolate, spring } from "remotion";
import { FPS } from "../theme";

const CLAMP = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** A smooth 0 → 1 settle starting at `delay`, like the app's own springs. */
export function settle(frame: number, delay = 0, damping = 200): number {
  return spring({ frame: frame - delay, fps: FPS, config: { damping, mass: 0.9 } });
}

/** A livelier 0 → 1 with a little overshoot, for things that pop in. */
export function pop(frame: number, delay = 0): number {
  return spring({ frame: frame - delay, fps: FPS, config: { damping: 13, stiffness: 160, mass: 0.7 } });
}

/** A fast, firm 0 → 1: words and cuts that must land on the beat. */
export function snap(frame: number, delay = 0): number {
  return spring({ frame: frame - delay, fps: FPS, config: { damping: 22, stiffness: 260, mass: 0.6 } });
}

/** Linear ramp between two frames, clamped. */
export function ramp(frame: number, from: number, to: number, output: [number, number] = [0, 1]): number {
  return interpolate(frame, [from, to], output, CLAMP);
}

/** Eased ramp (in and out) between two frames, clamped. */
export function glide(frame: number, from: number, to: number, output: [number, number] = [0, 1]): number {
  return interpolate(frame, [from, to], output, { ...CLAMP, easing: Easing.inOut(Easing.cubic) });
}

export function mix(from: number, to: number, progress: number): number {
  return from + (to - from) * progress;
}
