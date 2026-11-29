import { useCallback, useEffect, useState } from "react";

import { backend, BACKEND_EVENTS } from "../../shared/backend";
import type { DisplayControl, DisplayView } from "../../shared/types";
import { useBackendEvent } from "../../shared/use-backend-event";

interface DisplaysState {
  displays: DisplayView[];
  /** Applies a value right away on screen and sends it (Rust paces the writes). */
  setValue: (id: string, control: DisplayControl, value: number) => void;
}

/** The screens, kept in sync with displays/mod.rs. */
export function useDisplays(enabled: boolean): DisplaysState {
  const [displays, setDisplays] = useState<DisplayView[]>([]);

  useEffect(() => {
    if (!enabled) {
      setDisplays([]);
      return;
    }
    let alive = true;
    backend
      .displaysList()
      .then((list) => {
        if (alive) setDisplays(list);
      })
      .catch((error: unknown) => console.error("Cannot read the displays", error));
    return () => {
      alive = false;
    };
  }, [enabled]);

  useBackendEvent<DisplayView[]>(BACKEND_EVENTS.displaysChanged, (next) => {
    if (enabled) setDisplays(next);
  });

  const setValue = useCallback((id: string, control: DisplayControl, value: number) => {
    setDisplays((current) => current.map((display) => (display.id === id ? applyValue(display, control, value) : display)));
    backend.displaysSet(id, control, value).catch((error: unknown) => console.error("Cannot change the display", error));
  }, []);

  return { displays: enabled ? displays : [], setValue };
}

function applyValue(display: DisplayView, control: DisplayControl, value: number): DisplayView {
  if (control === "mute") return { ...display, muted: value !== 0 };
  if (control === "input") return { ...display, input: value };
  if (control === "colorPreset") return { ...display, colorPreset: value };
  return { ...display, [control]: value };
}
