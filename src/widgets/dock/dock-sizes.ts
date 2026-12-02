/**
 * The dock's frame, in CSS pixels. Keep in sync with `dock/geometry.rs`:
 * Rust sizes the window from these and only lets the pointer in over the bar.
 */
/** The bar resting on the bottom edge of the screen, by icon size (the medium one is the original). */
export const DOCK_BAR_HEIGHTS = { small: 48, medium: 58, large: 68 } as const;
/** The room above the bar where hovered icons grow: the window is the bar plus this. */
export const DOCK_LIFT_BAND = 38;
/** Concave shoulders joining the bar to the screen edge, like the notch's. */
export const DOCK_SHOULDER = 16;
