/**
 * The dock's frame, in CSS pixels. Keep in sync with `dock/geometry.rs`:
 * Rust sizes the window from these and only lets the pointer in over the bar.
 */
export const DOCK_WINDOW_HEIGHT = 96;
/** The bar resting on the bottom edge of the screen. */
export const DOCK_BAR_HEIGHT = 58;
/** Concave shoulders joining the bar to the screen edge, like the notch's. */
export const DOCK_SHOULDER = 16;
