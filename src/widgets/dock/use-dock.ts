import { useEffect, useState } from "react";

import { backend, BACKEND_EVENTS } from "../../shared/backend";
import type { DockApp } from "../../shared/types";
import { useBackendEvent } from "../../shared/use-backend-event";

export interface DockState {
  apps: DockApp[];
  /** False while the auto-hidden dock is away. */
  revealed: boolean;
}

/** The dock's apps and reveal state, kept current by Rust's events. */
export function useDock(): DockState {
  const [state, setState] = useState<DockState>({ apps: [], revealed: true });

  useEffect(() => {
    backend
      .dockState()
      .then(({ apps, revealed }) => setState({ apps, revealed }))
      .catch((error: unknown) => console.error("Cannot read the dock", error));
  }, []);

  useBackendEvent<DockApp[]>(BACKEND_EVENTS.dockApps, (apps) => setState((current) => ({ ...current, apps })));
  useBackendEvent<boolean>(BACKEND_EVENTS.dockReveal, (revealed) => setState((current) => ({ ...current, revealed })));

  return state;
}

/** The wallpaper, read once: Mica and Acrylic docks refract it (it is what lies behind them). */
export function useWallpaper(enabled: boolean): string | null {
  const [wallpaper, setWallpaper] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    backend
      .getWallpaper()
      .then((image) => {
        if (alive) setWallpaper(image);
      })
      .catch((error: unknown) => console.error("Cannot load the wallpaper", error));
    return () => {
      alive = false;
    };
  }, [enabled]);
  return wallpaper;
}
