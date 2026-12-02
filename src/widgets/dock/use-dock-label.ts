import { useEffect, type RefObject } from "react";

import { backend } from "../../shared/backend";

/** Resting this long on an icon shows its name. */
const LABEL_DELAY_MS = 450;
/** The same, when another icon's name is already showing. */
const LABEL_SWITCH_DELAY_MS = 90;

function centreOf(element: Element): number {
  const box = element.getBoundingClientRect();
  return box.left + box.width / 2;
}

/**
 * The name of an icon floats above the dock instead of a browser tooltip.
 * Icons that should have one carry `data-dock-label`; an app with windows has
 * none, since its previews name it. Leaving the icon, or pressing, takes it away.
 */
export function useDockLabel(rowRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    let current: HTMLElement | null = null;
    let timer: number | undefined;
    let shown = false;

    const hide = () => {
      window.clearTimeout(timer);
      current = null;
      if (!shown) return;
      shown = false;
      backend.dockHideLabel().catch((error: unknown) => console.error("Cannot hide the label", error));
    };

    const handleOver = (event: PointerEvent) => {
      const item = (event.target as Element | null)?.closest<HTMLElement>("[data-dock-label]") ?? null;
      if (item === current) return;
      window.clearTimeout(timer);
      const text = item?.dataset.dockLabel;
      if (!item || !text) {
        hide();
        return;
      }
      current = item;
      timer = window.setTimeout(() => {
        shown = true;
        backend.dockShowLabel(text, centreOf(item)).catch((error: unknown) => console.error("Cannot show the label", error));
      }, shown ? LABEL_SWITCH_DELAY_MS : LABEL_DELAY_MS);
    };

    row.addEventListener("pointerover", handleOver);
    row.addEventListener("pointerleave", hide);
    row.addEventListener("pointerdown", hide);
    return () => {
      window.clearTimeout(timer);
      row.removeEventListener("pointerover", handleOver);
      row.removeEventListener("pointerleave", hide);
      row.removeEventListener("pointerdown", hide);
    };
  }, [rowRef]);
}
