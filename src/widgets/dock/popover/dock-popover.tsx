import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { useApplyAppearance, useSettingsSnapshot } from "../../../shared/appearance";
import { backend, BACKEND_EVENTS } from "../../../shared/backend";
import type { LauncherBackdrop, MemberMenu, PopoverContent, PreviewSlot } from "../../../shared/types";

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
import { GroupDock } from "./group-dock";
import { ItemMenu } from "./item-menu";
import { StackGroupDock, StackGroupFloat, useStackPanel } from "./stack-group-dock";
import { loadStartImage } from "./launcher/dashboard/start-image";
import { Launcher } from "./launcher/launcher";
import { StackFan } from "./stack-fan";
import { DesktopsMenu, StartMenu } from "./system-menus";

import "./popover.css";

/** Room around the card for its shadow, in CSS px (the window is that much larger). */
const WINDOW_PADDING = 16;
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
  // A floating name has no shadow to make room for: it sits right above the icon.
  return standsOnDock(content.kind) || content.kind === "label" ? 0 : WINDOW_PADDING;
}

/** Window previews and a group's small dock stand on the dock's top edge, flush with it. */
function standsOnDock(kind: PopoverContent["kind"]): boolean {
  return kind === "previews" || kind === "group" || kind === "stackGroup";
}

/** The small docks of a group (apps or folders): drawn as the previews' small dock is. */
function isGroupKind(kind: PopoverContent["kind"]): kind is "group" | "stackGroup" {
  return kind === "group" || kind === "stackGroup";
}

/** The concave shoulders of a small dock, each side (popover.css `--pv-shoulder`). */
const SMALL_DOCK_SHOULDER = 11;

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
  /** What the pointer rests on in a group's small dock: an app (its previews show) or a folder (its name). */
  const [hoveredMember, setHoveredMember] = useState<string | null>(null);
  /** The menu of an app of the group, floating above its small dock. */
  const [memberMenu, setMemberMenu] = useState<MemberMenu | null>(null);
  /** A group's small dock wider than the dock: it stands on it through a neck. */
  const [wide, setWide] = useState(false);
  const [shown, setShown] = useState<number | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  /** The card with what floats above it (a menu, a fan): what the window is sized to. */
  const columnRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  /** A folder's fan or menu, floating above a group of stacks' small dock. */
  const stackPanel = useStackPanel(content?.generation ?? null);

  const contentRef = useRef(content);
  contentRef.current = content;
  const closingRef = useRef<number | null>(null);
  useBackendEvent<[number, PopoverContent | null]>(BACKEND_EVENTS.dockPopoverContent, ([generation, value]) => {
    // Previews replacing previews: the small dock stays, only its contents
    // change and it grows or shrinks to fit them (see the layout effect).
    const current = contentRef.current;
    const card = cardRef.current;
    const swaps =
      value !== null &&
      standsOnDock(value.kind) &&
      current !== null &&
      standsOnDock(current.value.kind) &&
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
    // A group's small dock opens on its icons; its previews follow the pointer.
    if (!swaps) setHoveredMember(null);
    setMemberMenu(null);
    setContent(value ? { generation, value } : null);
  });
  const [placement, setPlacement] = useState<{ generation: number; shift: number } | null>(null);
  const shiftRef = useRef(0);
  shiftRef.current = placement?.shift ?? 0;
  const morphFromRef = useRef<DOMRect | null>(null);
  const leftFromRef = useRef<number | null>(null);
  /**
   * The card is about to change size inside the same popover (another app's
   * previews in a group's small dock): remember where it is now, so the layout
   * effect and Rust's shift glide it to its new size.
   */
  const captureCard = useCallback(() => {
    const card = cardRef.current;
    if (!card) return;
    const box = card.getBoundingClientRect();
    morphFromRef.current = box;
    leftFromRef.current = box.left;
    card.getAnimations().filter((animation) => !(animation instanceof CSSTransition)).forEach((animation) => animation.cancel());
  }, []);
  const hoveredMemberRef = useRef(hoveredMember);
  hoveredMemberRef.current = hoveredMember;
  const hoverMember = useCallback(
    (id: string | null) => {
      if (hoveredMemberRef.current === id) return;
      captureCard();
      setHoveredMember(id);
    },
    [captureCard],
  );
  // An app's menu floats above the group's small dock, which stays as it is.
  useBackendEvent<MemberMenu | null>(BACKEND_EVENTS.dockPopoverMemberMenu, setMemberMenu);
  const closeMemberMenu = useCallback(() => {
    setMemberMenu(null);
    backend.dockMemberMenuClosed().catch((error: unknown) => console.error("Cannot put the menu away", error));
  }, []);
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

  // The Start panel's picture is read ahead: it opens with the panel, not after it.
  const startImage = settings?.settings.dock.startCenter === "image" ? settings.settings.dock.startImage : null;
  useEffect(() => {
    if (startImage) loadStartImage(startImage).catch((error: unknown) => console.warn("No Start picture", error));
  }, [startImage]);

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
    const column = columnRef.current;
    if (!card || !column || !content) return;
    // Wider than the dock's flat top, a group's small dock stands on it through
    // a neck (its contents' width decides, not the padding that changes with it).
    const laidOut = content.value;
    if (laidOut.kind === "group" || laidOut.kind === "stackGroup") {
      const inner = card.querySelector<HTMLElement>(".group-dock");
      const maxWidth = laidOut.maxWidth;
      const needed = inner !== null && maxWidth !== null && inner.offsetWidth + SMALL_DOCK_SHOULDER * 2 > maxWidth;
      if (needed !== wide) {
        setWide(needed);
        return;
      }
    }
    // What floats above the card (a menu, a fan) makes the window taller, never
    // wider: it is centred on the card and may reach past it, over the dock's
    // top edge that the window spans anyway.
    const columnPlace = offsetInWindow(column);
    const slots: PreviewSlot[] = [...card.querySelectorAll<HTMLElement>("[data-preview-slot]")].map((slot) => {
      // Relative to the card and what floats above it (plus the window's room
      // around them): where they stand in the window is Rust's to add.
      const place = offsetInWindow(slot);
      const left = place.left - columnPlace.left + WINDOW_PADDING;
      const top = place.top - columnPlace.top + WINDOW_PADDING;
      return { handle: Number(slot.dataset.previewSlot), left, top, width: slot.offsetWidth, height: slot.offsetHeight };
    });
    const floating = column.querySelector<HTMLElement>(".popover-float > *");
    backend
      .dockPopoverLayout(
        content.generation,
        card.offsetWidth + WINDOW_PADDING * 2,
        column.offsetHeight + WINDOW_PADDING + bottomPaddingOf(content.value),
        slots,
        floating ? floating.offsetWidth + WINDOW_PADDING * 2 : null,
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
  }, [content, hoveredMember, memberMenu, stackPanel.panel, wide]);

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
    const stands = content && standsOnDock(content.value.kind) ? WINDOW_PADDING + shiftRef.current : WINDOW_PADDING;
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
        settings={settings?.settings ?? null}
        shown={isShown}
        onClose={close}
      />
    );
  }

  // Previews wider than the dock stand on it through a neck as wide as its flat top.
  const previewsFit =
    content.value.kind === "previews" ? fitPreviews(content.value.windows, content.value.maxWidth) : null;
  const overhang = Boolean(previewsFit?.overhang) || (isGroupKind(content.value.kind) && wide);
  const neckWidth = standsOnDock(content.value.kind) && "maxWidth" in content.value ? content.value.maxWidth : null;
  const neckStyle = overhang && neckWidth !== null ? ({ "--neck-w": `${neckWidth}px` } as CSSProperties) : undefined;

  // The previews' window spans the dock's top edge: the card stands where
  // Rust says, at the bottom (flush with the dock), whatever its height.
  const stageStyle: CSSProperties = {
    padding: `${WINDOW_PADDING}px ${WINDOW_PADDING}px ${bottomPaddingOf(content.value)}px`,
    ...(standsOnDock(content.value.kind)
      ? {
          paddingLeft: WINDOW_PADDING + shiftRef.current,
          display: "flex",
          flexDirection: "column",
          justifyContent: "flex-end",
          alignItems: "flex-start",
        }
      : null),
  };

  // What floats above a group's small dock, which itself never changes for it.
  let floating: ReactNode = null;
  if (content.value.kind === "group" && memberMenu) {
    floating = (
      <div className="float-card">
        <DockMenu
          content={{ kind: "menu", app: memberMenu.app, categories: memberMenu.categories, entries: memberMenu.entries }}
          shown={isShown}
          onClose={closeMemberMenu}
        />
      </div>
    );
  } else if (content.value.kind === "stackGroup") {
    floating = <StackGroupFloat content={content.value} shown={isShown} stackPanel={stackPanel} />;
  }

  return (
    <div
      className="popover-stage"
      style={stageStyle}
    >
      <div ref={columnRef} className="popover-column">
      {floating && <div className="popover-float">{floating}</div>}
      <div
        ref={cardRef}
        className="popover"
        data-kind={isGroupKind(content.value.kind) ? "previews" : content.value.kind}
        data-overhang={overhang || undefined}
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
        {content.value.kind === "group" && (
          <GroupDock
            content={content.value}
            shown={isShown}
            hovered={hoveredMember}
            onHover={hoverMember}
            memberMenu={memberMenu}
            onCloseMemberMenu={closeMemberMenu}
            onClose={close}
          />
        )}
        {content.value.kind === "label" && <span className="dock-label">{content.value.text}</span>}
        {content.value.kind === "stackGroup" && (
          <StackGroupDock
            content={content.value}
            shown={isShown}
            hovered={hoveredMember}
            onHover={hoverMember}
            stackPanel={stackPanel}
            onClose={close}
          />
        )}
        {content.value.kind === "itemMenu" && <ItemMenu content={content.value} shown={isShown} onClose={close} />}
        {content.value.kind === "stack" && <StackFan content={content.value} shown={isShown} leaving={closing === content.generation} onClose={close} />}
        {content.value.kind === "desktops" && (
          <DesktopsMenu desktops={content.value.desktops} shown={isShown} onClose={close} />
        )}
      </div>
      </div>
    </div>
  );
}
