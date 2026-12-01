import { useCallback, useEffect, useRef, type RefObject } from "react";

import { backend } from "../../shared/backend";

/** The volume's small dock sinks back first; the previews rise after it. */
const RETURN_AFTER_VOLUME_MS = 180;

interface HoveredApp {
  id: string;
  /** Horizontal centre of its icon, CSS px in the dock window. */
  anchorX: number;
}

function centreOf(element: Element): number {
  const box = element.getBoundingClientRect();
  return box.left + box.width / 2;
}

function failed(action: string) {
  return (error: unknown) => console.error(`Cannot ${action}`, error);
}

/**
 * The dock shows one small dock at a time above its edge: an app's window
 * previews, or the volume bar. Previews follow the pointer: they go as soon
 * as it rests on a part of the dock without any (an app with no window, a
 * button, a gap). The volume takes their place while the wheel turns, then
 * hands it back to the previews of the app still under the pointer.
 *
 * Returns what the dock items call to ask for their previews.
 */
export function usePreviewHandoff(rowRef: RefObject<HTMLElement | null>, volumeVisible: boolean) {
  const hoveredRef = useRef<HoveredApp | null>(null);
  const volumeVisibleRef = useRef(volumeVisible);
  volumeVisibleRef.current = volumeVisible;

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const handleOver = (event: PointerEvent) => {
      const item = (event.target as Element | null)?.closest<HTMLElement>("[data-dock-item]");
      const id = item?.dataset.running === "true" ? item.dataset.appId : undefined;
      if (item && id) {
        hoveredRef.current = { id, anchorX: centreOf(item) };
        return;
      }
      // Off a running app: its previews must not stay.
      if (hoveredRef.current) {
        hoveredRef.current = null;
        backend.dockHidePreviews().catch(failed("hide the previews"));
      }
    };
    const handleLeave = () => {
      hoveredRef.current = null;
    };
    row.addEventListener("pointerover", handleOver);
    row.addEventListener("pointerleave", handleLeave);
    return () => {
      row.removeEventListener("pointerover", handleOver);
      row.removeEventListener("pointerleave", handleLeave);
    };
  }, [rowRef]);

  // The volume takes the room, then gives it back.
  const wasVisibleRef = useRef(false);
  useEffect(() => {
    const wasVisible = wasVisibleRef.current;
    wasVisibleRef.current = volumeVisible;
    if (volumeVisible) {
      if (!wasVisible) backend.dockHidePreviews().catch(failed("hide the previews"));
      return;
    }
    if (!wasVisible) return;
    const timer = window.setTimeout(() => {
      const hovered = hoveredRef.current;
      if (!hovered || volumeVisibleRef.current) return;
      backend.dockShowPreviews(hovered.id, hovered.anchorX).catch(failed("show the previews"));
    }, RETURN_AFTER_VOLUME_MS);
    return () => window.clearTimeout(timer);
  }, [volumeVisible]);

  return useCallback((id: string, anchorX: number) => {
    // While the volume shows, the previews wait for it to go.
    if (volumeVisibleRef.current) return;
    backend.dockShowPreviews(id, anchorX).catch(failed("show the previews"));
  }, []);
}
