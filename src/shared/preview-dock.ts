import { previewIconTarget } from "./preview-icons";
import type { DockApp, DockSnapshot } from "./types";

type Emit = (event: string, payload: unknown) => void;

/**
 * Sample apps for the browser preview. Their icons come from
 * `preview-icons.local/` when this PC has it (see preview-icons.ts).
 */
/** A sample app: no badge, no gap, not in a group, unless the sample says so. */
function sample(app: Pick<DockApp, "id" | "name"> & Partial<DockApp>): DockApp {
  return {
    executable: previewIconTarget(app.name),
    windows: [],
    active: false,
    pinned: false,
    group: null,
    gap: null,
    badge: 0,
    attention: false,
    ...app,
  };
}

const win = (handle: number, title: string, minimized = false) => ({ handle, title, minimized });

const PREVIEW_DOCK_APPS: DockApp[] = [
  sample({ id: "explorer", name: "File Explorer", pinned: true, group: "g1" }),
  sample({ id: "outlook", name: "Outlook", pinned: true, group: "g1", gap: "line", badge: 3 }),
  sample({ id: "code", name: "Visual Studio Code", pinned: true, gap: "space", windows: [win(4, "main.rs")] }),
  sample({ id: "discord", name: "Discord", pinned: true, badge: 12, windows: [win(6, "(12) Friends")] }),
  sample({ id: "chrome", name: "Google Chrome", active: true, windows: [win(2, "Inbox"), win(3, "Docs")] }),
  sample({ id: "figma", name: "Figma", windows: [win(7, "Dock redesign")] }),
  sample({ id: "terminal", name: "Windows Terminal", windows: [win(5, "bun run dev", true)] }),
  sample({ id: "steam", name: "Steam", attention: true, windows: [win(8, "Library")] }),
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
