import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { BACKEND_EVENTS } from "../../shared/backend";
import { useBackendEvent } from "../../shared/use-backend-event";

const FIRST_DELAY_MS = 350;
const GAP_PX = 8;
const SCREEN_MARGIN = 8;

interface Anchor {
  text: string;
  box: DOMRect;
}

/**
 * The name of the app or of the tile under the pointer: any element with a
 * `data-label`. The first one waits a little, the next ones follow at once.
 */
export function HoverLabel({ disabled }: { disabled: boolean }) {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const visible = anchor !== null && !disabled;

  useEffect(() => {
    let timer = 0;
    let shown = false;
    const hide = () => {
      window.clearTimeout(timer);
      shown = false;
      setAnchor(null);
    };
    const follow = (event: PointerEvent) => {
      const element = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-label]") : null;
      window.clearTimeout(timer);
      if (!element || event.buttons !== 0) return hide();
      const show = () => {
        shown = true;
        setAnchor({ text: element.dataset.label ?? "", box: element.getBoundingClientRect() });
      };
      if (shown) show();
      else timer = window.setTimeout(show, FIRST_DELAY_MS);
    };
    document.addEventListener("pointerover", follow);
    document.addEventListener("pointerdown", hide);
    document.documentElement.addEventListener("pointerleave", hide);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerover", follow);
      document.removeEventListener("pointerdown", hide);
      document.documentElement.removeEventListener("pointerleave", hide);
    };
  }, []);
  // At the desktop's level the pointer goes to Explorer without leaving the page.
  useBackendEvent(BACKEND_EVENTS.desktopPointerLeft, () => setAnchor(null));

  useLayoutEffect(() => {
    const label = labelRef.current;
    if (!label || !anchor) return;
    const { box } = anchor;
    const { offsetWidth: width, offsetHeight: height } = label;
    const left = Math.min(
      window.innerWidth - width - SCREEN_MARGIN,
      Math.max(SCREEN_MARGIN, box.left + box.width / 2 - width / 2),
    );
    const below = box.bottom + GAP_PX + height < window.innerHeight - SCREEN_MARGIN;
    label.style.transform = `translate(${left}px, ${below ? box.bottom + GAP_PX : box.top - GAP_PX - height}px)`;
  }, [anchor]);

  return (
    <div ref={labelRef} className="desk-label" data-on={visible} aria-hidden="true">
      {anchor?.text}
    </div>
  );
}
