import type { WidgetTab } from "../../shared/types";

/**
 * Each widget gets the notch size its content needs: the shape morphs from one
 * to the other when the user switches widgets (open) or activities (folded).
 *
 * The notch window is 760px wide (`WINDOW_WIDTH` in notch.rs): open widths
 * stay under ~720px so the drop shadow is not cut.
 */
export const OPEN_PANEL_WIDTHS: Record<WidgetTab, number> = {
  // Room for names and paths, yet under half of a 13-inch laptop's screen; still wide enough for labelled tabs.
  search: 560,
  // A carousel: the front card and three more on each side (carousel-motion.ts).
  recents: 560,
  // Name, slider and value per screen.
  displays: 620,
  // A ring and the presets beside it (the eight default presets on one line).
  timer: 600,
  // One cover, one title, three buttons.
  music: 480,
};

/**
 * Below this panel width, the header cannot show every tab with its label
 * (five labelled tabs and the settings button take ~525px in French):
 * inactive tabs fold to their icon, the active one keeps its label.
 */
export const COMPACT_HEADER_BELOW = 540;

/** What can live in the folded notch. With two at once, one takes the bubble. */
export type Activity = "music" | "timer";

/** The plain notch, nothing playing. Keep in sync with `--notch-idle-w` in notch-shape.css. */
export const IDLE_NOTCH_WIDTH = 196;

/** The folded notch while an activity lives in it (it carries its light). */
export const IDLE_ACTIVITY_WIDTHS: Record<Activity, number> = {
  // Cover on the left, audio bars on the right.
  music: 224,
  // Icon on the left, a short time on the right.
  timer: 184,
};

export function openPanelWidth(tab: WidgetTab): number {
  return OPEN_PANEL_WIDTHS[tab];
}

export function hasCompactHeader(tab: WidgetTab): boolean {
  return OPEN_PANEL_WIDTHS[tab] < COMPACT_HEADER_BELOW;
}

/**
 * Width of the folded notch. A screenshot flash borrows the music width: it
 * shows a thumbnail where music shows its cover.
 */
export function idleNotchWidth(activity: Activity | "screenshot" | null): number {
  if (activity === null) return IDLE_NOTCH_WIDTH;
  if (activity === "screenshot") return IDLE_ACTIVITY_WIDTHS.music;
  return IDLE_ACTIVITY_WIDTHS[activity];
}
