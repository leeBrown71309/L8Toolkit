import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";

import { useApplyAppearance, useSettingsSnapshot } from "../../../shared/appearance";
import { backend, BACKEND_EVENTS } from "../../../shared/backend";
import type { LauncherBackdrop, PopoverContent, PreviewSlot } from "../../../shared/types";

/** Decodes the Start panel's images before it shows: they appear with it, not a frame later. */
async function decodeBackdrop(backdrop: LauncherBackdrop): Promise<void> {
  const sources = [backdrop.stage, backdrop.frost].filter((source): source is string => source !== null);
  await Promise.all(
    sources.map((source) => {
      const image = new Image();
      image.src = source;
      return image.decode().catch((error: unknown) => console.warn("Cannot decode the Start backdrop", error));
    }),
  );
}
import { useBackendEvent } from "../../../shared/use-backend-event";
import { useWallpaper } from "../use-dock";
import { DockMenu } from "./dock-menu";
import { DockPreviews, fitPreviews } from "./dock-previews";
import { Launcher } from "./launcher/launcher";
import { DesktopsMenu, StartMenu } from "./system-menus";

import "./popover.css";

/** Room around the card for its shadow, in CSS px (the window is that much larger). */
const WINDOW_PADDING = 16;
/** The timer's default focus period, until the settings arrive. */
const DEFAULT_FOCUS_MINUTES = 25;
/** The previews' card grows, shrinks and moves to the next app's previews. */
const MORPH_MS = 260;
const MORPH_EASING = "cubic-bezier(0.23, 1, 0.32, 1)";
/** The new previews fade in over the old ones' going. */
const CONTENT_FADE_MS = 180;

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
/** A blur this soon after the popover shows is the focus settling, not a click elsewhere. */
const OPENING_GRACE_MS = 350;
/** A blur counts only if the focus has not come back after this long. */
const BLUR_RECHECK_MS = 120;

/** The previews stand on the dock's top edge: no room under them (Rust places them flush). */
function bottomPaddingOf(content: PopoverContent): number {
  return content.kind === "previews" ? 0 : WINDOW_PADDING;
}

/** Position of an element in the window, untouched by transforms (the entrance animation). */
function offsetInWindow(element: HTMLElement): { left: number; top: number } {
  let left = 0;
  let top = 0;
  let current: HTMLElement | null = element;
  while (current) {
    left += current.offsetLeft;
    top += current.offsetTop;
    current = current.offsetParent as HTMLElement | null;
  }
  return { left, top };
}

/**
 * The dock's popover window: an app's right-click menu (with its jump list)
 * or its window previews, in the dock's own theme and material. Rust sends
 * the content; the page lays it out, reports its size and where the live
 * previews go, then plays its entrance once Rust has placed the window.
 */
export function DockPopover() {
  const settings = useSettingsSnapshot();
  const appearance = settings?.settings.dock.appearance;
  useApplyAppearance(appearance, settings?.systemAccentColor ?? null);
  const refracts = appearance?.material === "mica" || appearance?.material === "acrylic";
  const wallpaper = useWallpaper(refracts);

  const [content, setContent] = useState<{ generation: number; value: PopoverContent } | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);

  const contentRef = useRef(content);
  contentRef.current = content;
  const closingRef = useRef<number | null>(null);
  useBackendEvent<[number, PopoverContent | null]>(BACKEND_EVENTS.dockPopoverContent, ([generation, value]) => {
    // Previews replacing previews: the small dock stays, only its contents
    // change and it grows or shrinks to fit them (see the layout effect).
    const current = contentRef.current;
    const card = cardRef.current;
    const swaps =
      value?.kind === "previews" &&
      current?.value.kind === "previews" &&
      closingRef.current !== current.generation &&
      card !== null;
    if (swaps) {
      // Where the card is right now, even mid-animation, before it is cancelled.
      const box = card.getBoundingClientRect();
      morphFromRef.current = box;
      leftFromRef.current = box.left;
      card.getAnimations().filter((animation) => !(animation instanceof CSSTransition)).forEach((animation) => animation.cancel());
    } else {
      morphFromRef.current = null;
      leftFromRef.current = null;
      setPlacement(null);
    }
    setShown(swaps ? generation : null);
    setContent(value ? { generation, value } : null);
  });
  const [placement, setPlacement] = useState<{ generation: number; shift: number } | null>(null);
  const shiftRef = useRef(0);
  shiftRef.current = placement?.shift ?? 0;
  const morphFromRef = useRef<DOMRect | null>(null);
  const leftFromRef = useRef<number | null>(null);
  useBackendEvent<[number, number]>(BACKEND_EVENTS.dockPopoverShift, ([generation, shift]) => {
    setPlacement({ generation, shift });
  });
  const shownAtRef = useRef(0);
  useBackendEvent<number>(BACKEND_EVENTS.dockPopoverShown, (generation) => {
    shownAtRef.current = performance.now();
    setShown(generation);
  });
  const [closing, setClosing] = useState<number | null>(null);
  useBackendEvent<number>(BACKEND_EVENTS.dockPopoverClosing, (generation) => {
    closingRef.current = generation;
    setClosing(generation);
  });

  useEffect(() => {
    backend.dockPopoverReady().catch((error: unknown) => console.error("Cannot start the dock popover", error));
    const block = (event: Event) => event.preventDefault();
    document.addEventListener("contextmenu", block);
    return () => document.removeEventListener("contextmenu", block);
  }, []);

  // Laid out: tell Rust the size and where each live preview goes.
  useLayoutEffect(() => {
    if (content?.value.kind === "launcher") {
      // The Start panel takes the whole screen: Rust sizes it, once its
      // backdrop is decoded so both appear in the same frame.
      const { generation } = content;
      decodeBackdrop(content.value.backdrop)
        .then(() => backend.dockPopoverLayout(generation, 0, 0, []))
        .catch((error: unknown) => console.error("Cannot place the Start panel", error));
      return;
    }
    const card = cardRef.current;
    if (!card || !content) return;
    const cardPlace = offsetInWindow(card);
    const slots: PreviewSlot[] = [...card.querySelectorAll<HTMLElement>("[data-preview-slot]")].map((slot) => {
      // Relative to the card (plus the window's room around it): where the card
      // stands in the window is Rust's to add, whatever size the window has now.
      const place = offsetInWindow(slot);
      const left = place.left - cardPlace.left + WINDOW_PADDING;
      const top = place.top - cardPlace.top + WINDOW_PADDING;
      return { handle: Number(slot.dataset.previewSlot), left, top, width: slot.offsetWidth, height: slot.offsetHeight };
    });
    backend
      .dockPopoverLayout(
        content.generation,
        card.offsetWidth + WINDOW_PADDING * 2,
        card.offsetHeight + WINDOW_PADDING + bottomPaddingOf(content.value),
        slots,
      )
      .catch((error: unknown) => console.error("Cannot place the dock popover", error));

    // Previews that replaced other previews: the card grows or shrinks from
    // its old size to the new one, the new contents fading in.
    const from = morphFromRef.current;
    morphFromRef.current = null;
    if (!from || prefersReducedMotion()) return;
    const width = card.offsetWidth;
    const height = card.offsetHeight;
    card.style.overflow = "clip";
    const growth = card.animate(
      [
        { width: `${from.width}px`, height: `${from.height}px` },
        { width: `${width}px`, height: `${height}px` },
      ],
      { duration: MORPH_MS, easing: MORPH_EASING },
    );
    const settle = () => {
      card.style.overflow = "";
    };
    growth.onfinish = settle;
    growth.oncancel = settle;
    card
      .querySelector(".previews")
      ?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: CONTENT_FADE_MS, delay: 40, easing: "ease-out", fill: "backwards" });
  }, [content]);

  // Rust placed the card in the window: it moves there from where it was.
  useLayoutEffect(() => {
    const card = cardRef.current;
    const fromLeft = leftFromRef.current;
    if (!card || fromLeft === null || !placement) return;
    leftFromRef.current = null;
    const distance = fromLeft - card.getBoundingClientRect().left;
    if (Math.abs(distance) < 0.5 || prefersReducedMotion()) return;
    card.animate([{ marginLeft: `${distance}px` }, { marginLeft: "0px" }], { duration: MORPH_MS, easing: MORPH_EASING });
  }, [placement]);

  // Mica and Acrylic refract the wallpaper, laid out over the whole screen.
  useLayoutEffect(() => {
    const layer = backdropRef.current;
    if (!layer || !wallpaper || shown === null) return;
    // The layer is the screen, seen from the card: where the card stands in the
    // window (previews sit at the bottom, away from the window's left).
    const stands = content?.value.kind === "previews" ? WINDOW_PADDING + shiftRef.current : WINDOW_PADDING;
    layer.style.left = `${-(window.screenX + stands)}px`;
    layer.style.top = `${-(window.screenY + (cardRef.current?.offsetTop ?? WINDOW_PADDING))}px`;
    layer.style.width = `${window.screen.width}px`;
    layer.style.height = `${window.screen.height}px`;
  }, [wallpaper, shown, placement, content]);

  const close = useCallback((restoreFocus: boolean) => {
    backend.dockPopoverClose(restoreFocus).catch((error: unknown) => console.error("Cannot close the dock popover", error));
  }, []);

  // A menu closes when the user goes elsewhere, as every menu does.
  useEffect(() => {
    if (!content || content.value.kind === "previews") return;
    let recheck: number | undefined;
    // Windows hands the focus around while a panel opens (the dock is raised,
    // the previous app lets go): a blur right then, or one that heals at once,
    // is not the user going elsewhere. Closing on it made the panel flash and
    // vanish.
    const handleBlur = () => {
      window.clearTimeout(recheck);
      const sinceShown = performance.now() - shownAtRef.current;
      const delay = sinceShown < OPENING_GRACE_MS ? OPENING_GRACE_MS - sinceShown + BLUR_RECHECK_MS : BLUR_RECHECK_MS;
      recheck = window.setTimeout(() => {
        if (!document.hasFocus()) close(false);
      }, delay);
    };
    const handleFocus = () => window.clearTimeout(recheck);
    window.addEventListener("blur", handleBlur);
    window.addEventListener("focus", handleFocus);
    return () => {
      window.clearTimeout(recheck);
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("focus", handleFocus);
    };
  }, [content, close]);

  if (!content) return null;
  const isShown = shown === content.generation;

  if (content.value.kind === "launcher") {
    return (
      <Launcher
        overview={content.value.overview}
        showPhone={content.value.showPhone}
        backdrop={content.value.backdrop}
        dockHeight={content.value.dockHeight}
        leaving={closing === content.generation}
        focusMinutes={settings?.settings.timer.focusMinutes ?? DEFAULT_FOCUS_MINUTES}
        shown={isShown}
        onClose={close}
      />
    );
  }

  // Previews wider than the dock stand on it through a neck as wide as its flat top.
  const previewsFit =
    content.value.kind === "previews" ? fitPreviews(content.value.windows, content.value.maxWidth) : null;
  const neckStyle =
    previewsFit?.overhang && content.value.kind === "previews" && content.value.maxWidth !== null
      ? ({ "--neck-w": `${content.value.maxWidth}px` } as CSSProperties)
      : undefined;

  // The previews' window spans the dock's top edge: the card stands where
  // Rust says, at the bottom (flush with the dock), whatever its height.
  const stageStyle: CSSProperties = {
    padding: `${WINDOW_PADDING}px ${WINDOW_PADDING}px ${bottomPaddingOf(content.value)}px`,
    ...(content.value.kind === "previews"
      ? {
          paddingLeft: WINDOW_PADDING + shiftRef.current,
          display: "flex",
          flexDirection: "column",
          justifyContent: "flex-end",
          alignItems: "flex-start",
        }
      : null),
  };

  return (
    <div
      className="popover-stage"
      style={stageStyle}
    >
      <div
        ref={cardRef}
        className="popover"
        data-kind={content.value.kind}
        data-overhang={previewsFit?.overhang || undefined}
        style={neckStyle}
        data-shown={isShown && closing !== content.generation}
        data-leaving={closing === content.generation}
      >
        <div className="popover__surface" aria-hidden="true">
          {wallpaper && refracts && (
            <div ref={backdropRef} className="popover__backdrop" style={{ backgroundImage: `url("${wallpaper}")` }} />
          )}
        </div>
        {content.value.kind === "menu" && <DockMenu content={content.value} shown={isShown} onClose={close} />}
        {content.value.kind === "previews" && <DockPreviews content={content.value} />}
        {content.value.kind === "start" && <StartMenu shown={isShown} onClose={close} />}
        {content.value.kind === "desktops" && (
          <DesktopsMenu desktops={content.value.desktops} shown={isShown} onClose={close} />
        )}
      </div>
    </div>
  );
}
