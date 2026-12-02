import { previewIconTarget } from "./preview-icons";
import type { DockApp, DockSnapshot } from "./types";

type Emit = (event: string, payload: unknown) => void;

/**
 * Sample apps for the browser preview. Their icons come from
 * `preview-icons.local/` when this PC has it (see preview-icons.ts).
 */
const PREVIEW_DOCK_APPS: DockApp[] = [
  { id: "explorer", executable: previewIconTarget("File Explorer"), name: "File Explorer", windows: [], active: false, pinned: true, group: "g1" },
  { id: "outlook", executable: previewIconTarget("Outlook"), name: "Outlook", windows: [], active: false, pinned: true, group: "g1" },
  {
    id: "chrome",
    executable: previewIconTarget("Google Chrome"),
    name: "Google Chrome",
    windows: [
      { handle: 2, title: "Inbox", minimized: false },
      { handle: 3, title: "Docs", minimized: false },
    ],
    active: true,
    pinned: false,
    group: null,
  },
  { id: "code", executable: previewIconTarget("Visual Studio Code"), name: "Visual Studio Code", windows: [{ handle: 4, title: "main.rs", minimized: false }], active: false, pinned: false, group: null },
  { id: "discord", executable: previewIconTarget("Discord"), name: "Discord", windows: [{ handle: 6, title: "Friends", minimized: false }], active: false, pinned: false, group: null },
  { id: "figma", executable: previewIconTarget("Figma"), name: "Figma", windows: [{ handle: 7, title: "Dock redesign", minimized: false }], active: false, pinned: false, group: null },
  { id: "terminal", executable: previewIconTarget("Windows Terminal"), name: "Windows Terminal", windows: [{ handle: 5, title: "bun run dev", minimized: true }], active: false, pinned: false, group: null },
  { id: "steam", executable: previewIconTarget("Steam"), name: "Steam", windows: [{ handle: 8, title: "Library", minimized: false }], active: false, pinned: false, group: null },
];

/**
 * Dock state for `?window=dock` in a browser: clicking an app makes it
 * active (or minimises it), like the real one.
 * Console: `l8Preview.dock.reveal(false)` / `reveal(true)` for the auto-hide motion.
 */
export function createPreviewDock(emit: Emit) {
  let apps = PREVIEW_DOCK_APPS.map((app) => ({ ...app, windows: [...app.windows] }));
  let revealed = true;

  const activate = (id: string) => {
    const target = apps.find((app) => app.id === id);
    if (!target) return;
    const minimize = target.active;
    apps = apps.map((app) => ({
      ...app,
      active: app.id === id && !minimize,
      windows: app.id === id ? app.windows.map((window) => ({ ...window, minimized: minimize })) : app.windows,
    }));
    emit("dock:apps", apps);
  };

  const reveal = (next: boolean) => {
    revealed = next;
    emit("dock:reveal", revealed);
  };

  const snapshot = (): DockSnapshot => ({ apps, mode: "reserved", revealed });

  return { snapshot, activate, reveal };
}
