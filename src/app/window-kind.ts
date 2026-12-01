export type WindowKind = "notch" | "settings" | "dock" | "dock-popover" | "status-area";

const NAMED_WINDOWS = new Set<string>(["settings", "dock", "dock-popover", "status-area"]);

/** The docks of the other screens: `dock-screen-1`, `dock-screen-2`... (see `dock::SECONDARY_LABEL_PREFIX`). */
const SECONDARY_DOCK_PREFIX = "dock-screen-";

/** What a window renders, from its Tauri label (the notch is the default). */
export function windowKindForLabel(label: string | null): WindowKind {
  if (label === null) return "notch";
  if (label.startsWith(SECONDARY_DOCK_PREFIX)) return "dock";
  return NAMED_WINDOWS.has(label) ? (label as WindowKind) : "notch";
}
