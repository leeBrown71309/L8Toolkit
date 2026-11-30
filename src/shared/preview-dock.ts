import type { DockApp, DockSnapshot } from "./types";

type Emit = (event: string, payload: unknown) => void;

/** Generic apps for the browser preview (no real executables, no brands). */
const PREVIEW_DOCK_APPS: DockApp[] = [
  { id: "mail", executable: null, name: "Mail", windows: [], active: false, pinned: true },
  { id: "files", executable: null, name: "Files", windows: [{ handle: 1, title: "Documents", minimized: false }], active: false, pinned: false },
  {
    id: "browser",
    executable: null,
    name: "Browser",
    windows: [
      { handle: 2, title: "Inbox", minimized: false },
      { handle: 3, title: "Docs", minimized: false },
    ],
    active: true,
    pinned: false,
  },
  { id: "editor", executable: null, name: "Editor", windows: [{ handle: 4, title: "main.rs", minimized: false }], active: false, pinned: false },
  { id: "terminal", executable: null, name: "Terminal", windows: [{ handle: 5, title: "bun run dev", minimized: true }], active: false, pinned: false },
  { id: "player", executable: null, name: "Player", windows: [{ handle: 6, title: "Playlist", minimized: false }], active: false, pinned: false },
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
