export type WindowKind = "notch" | "settings" | "dock" | "dock-popover" | "status-area" | "desktop";

const NAMED_WINDOWS = new Set<string>(["settings", "dock", "dock-popover", "status-area", "desktop"]);

/** The docks of the other screens: `dock-screen-1`, `dock-screen-2`... (see `dock::SECONDARY_LABEL_PREFIX`). */
const SECONDARY_DOCK_PREFIX = "dock-screen-";
/** Same for the desktop widgets (see `SECONDARY_LABEL_PREFIX` in desktop/mod.rs). */
const SECONDARY_DESKTOP_PREFIX = "desktop-screen-";

/** What a window renders, from its Tauri label (the notch is the default). */
export function windowKindForLabel(label: string | null): WindowKind {
  if (label === null) return "notch";
  if (label.startsWith(SECONDARY_DOCK_PREFIX)) return "dock";
  if (label.startsWith(SECONDARY_DESKTOP_PREFIX)) return "desktop";
  return NAMED_WINDOWS.has(label) ? (label as WindowKind) : "notch";
}
