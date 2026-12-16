import { FolderPlus } from "@phosphor-icons/react";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";


import { useI18n } from "../../i18n/i18n-context";
import { useApplyAppearance, useSettingsSnapshot } from "../../shared/appearance";
import { backend, BACKEND_EVENTS } from "../../shared/backend";
import { useBackendEvent } from "../../shared/use-backend-event";
import { DEFAULT_DOCK_ANIMATION, dockAnimationStyle, NO_WAVE_RANGE, WAVE_RANGE } from "./dock-animation";
import { DesktopsGlyph, SettingsGlyph } from "./dock-glyphs";
import { DockGroup } from "./dock-group";
import { DockItem } from "./dock-item";
import { DockStack } from "./dock-stack";
import { DockStackGroup } from "./dock-stack-group";
import { buildRow, buildStackRow, groupKey, moveRowItem, moveStackItem } from "./row";
import { useDock, useWallpaper } from "./use-dock";
import { useDockLabel } from "./use-dock-label";
import { useDockReorder } from "./use-dock-reorder";
import { useMagnification } from "./use-magnification";
import { usePreviewHandoff } from "./use-preview-handoff";
import { useWheelVolume } from "./use-wheel-volume";
import { VolumeDock } from "./volume-dock";

import "./dock.css";

/** The horizontal centre of an element, in the dock window (CSS px). */
function centreOf(element: Element): number {
  const box = element.getBoundingClientRect();
  return box.left + box.width / 2;
}

/**
 * A narrower bar is reported late: the window must keep its room while the
 * shape shrinks into it, or the shape would be cut at the window's edges.
 */
const SHRINK_REPORT_DELAY_MS = 480;

/** A moved icon's guessed place is dropped after this long if Rust did not confirm it. */
const PENDING_MOVE_MS = 1500;

/**
 * L8's Start mark, not Windows' four squares (too close to the Desktops
 * button): a panel with the app's notch cut into its top edge, and two
 * small orbs floating beside it, like the Start panel and its satellites.
 */
function StartGlyph() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <mask id="start-glyph-notch">
          <rect width="24" height="24" fill="#fff" />
          <rect x="9" y="2" width="6" height="4.6" rx="2.3" fill="#000" />
        </mask>
      </defs>
      <g className="start-glyph__panel">
        <rect x="5" y="3.5" width="14" height="17" rx="4.2" mask="url(#start-glyph-notch)" />
      </g>
      <circle className="start-glyph__orb start-glyph__orb--left" cx="2.4" cy="9" r="1.6" />
      <circle className="start-glyph__orb start-glyph__orb--right" cx="21.6" cy="15.5" r="1.6" />
    </svg>
  );
}

/** Sends the bar's width to Rust, which sizes the window around it. */
function useReportedWidth(rowRef: React.RefObject<HTMLElement | null>, stageRef: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const row = rowRef.current;
    const stage = stageRef.current;
    if (!row || !stage) return;
    let reported = 0;
    let shrinkTimer: number | undefined;
    const send = (width: number) => {
      reported = width;
      backend.dockSetWidth(width).catch((error: unknown) => console.error("Cannot size the dock", error));
    };
    const observer = new ResizeObserver(() => {
      const width = Math.ceil(row.offsetWidth);
      // The shape follows the row through a registered property (it morphs).
      stage.style.setProperty("--dock-w-target", `${width}px`);
      window.clearTimeout(shrinkTimer);
      if (width >= reported) send(width);
      else shrinkTimer = window.setTimeout(() => send(width), SHRINK_REPORT_DELAY_MS);
    });
    observer.observe(row);
    return () => {
      observer.disconnect();
      window.clearTimeout(shrinkTimer);
    };
  }, [rowRef, stageRef]);
}

/**
 * Tells Rust where each app's icon is, as laid out (not as grown by the
 * hover): a minimised window pours into it.
 */
function useReportedIcons(
  rowRef: React.RefObject<HTMLElement | null>,
  stageRef: React.RefObject<HTMLElement | null>,
  row: readonly unknown[],
) {
  useEffect(() => {
    const element = rowRef.current;
    const stage = stageRef.current;
    if (!element || !stage) return;
    let reported = "";
    const report = () => {
      const icons = [...element.querySelectorAll<HTMLElement>("[data-app-id]")].map((item) => ({
        key: item.dataset.appId ?? "",
        offset: element.offsetLeft + item.offsetLeft + item.offsetWidth / 2 - stage.clientWidth / 2,
        width: item.offsetWidth,
      }));
      const current = JSON.stringify(icons);
      if (current === reported) return;
      reported = current;
      backend.dockSetIcons(icons).catch((error: unknown) => console.error("Cannot place the icons", error));
    };
    report();
    const observer = new ResizeObserver(report);
    observer.observe(element);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [rowRef, stageRef, row]);
}

/** Mica and Acrylic refract the wallpaper, laid out over the whole screen. */
function useAlignedBackdrop(layerRef: React.RefObject<HTMLElement | null>, image: string | null) {
  useLayoutEffect(() => {
    const layer = layerRef.current;
    if (!layer || !image) return;
    const align = () => {
      layer.style.left = `${-window.screenX}px`;
      layer.style.top = `${-window.screenY}px`;
      layer.style.width = `${window.screen.width}px`;
      layer.style.height = `${window.screen.height}px`;
    };
    align();
    window.addEventListener("resize", align);
    return () => window.removeEventListener("resize", align);
  }, [layerRef, image]);
}

/**
 * The dock window (prototype): the notch turned upside down. A bar rests on
 * the bottom edge of the screen and flows into it through concave shoulders;
 * it pours up when it comes in and sinks back into the edge when it goes
 * away. The active app sits on a pill, lit from the rim above it.
 */
export function DockApp() {
  const { t } = useI18n();
  const settings = useSettingsSnapshot();
  const dock = settings?.settings.dock;
  // The dock's own look, not the notch's.
  const appearance = dock?.appearance;
  useApplyAppearance(appearance, settings?.systemAccentColor ?? null);
  const animation = dock?.animation ?? DEFAULT_DOCK_ANIMATION;
  const showDots = dock?.showRunningIndicators ?? true;
  const showBadges = dock?.showBadges ?? true;
  const refracts = appearance?.material === "mica" || appearance?.material === "acrylic";
  const wallpaper = useWallpaper(refracts);
  const { apps: dockApps, revealed } = useDock();
  // The row's icons: an app, or a group of apps as one icon.
  const baseRow = useMemo(() => buildRow(dockApps), [dockApps]);
  const baseRowRef = useRef(baseRow);
  baseRowRef.current = baseRow;
  // A dropped icon shows in its new place at once; Rust's answer replaces it.
  const [pendingMove, setPendingMove] = useState<{ key: string; to: number } | null>(null);
  useEffect(() => {
    setPendingMove(null);
  }, [dockApps]);
  useEffect(() => {
    if (!pendingMove) return;
    // Rust may have nothing to change (and so nothing to say): do not keep a guess.
    const timer = window.setTimeout(() => setPendingMove(null), PENDING_MOVE_MS);
    return () => window.clearTimeout(timer);
  }, [pendingMove]);
  const row = useMemo(
    () => (pendingMove ? (moveRowItem(baseRow, pendingMove.key, pendingMove.to)?.items ?? baseRow) : baseRow),
    [baseRow, pendingMove],
  );
  const apps = useMemo(() => row.flatMap((item) => item.apps), [row]);
  const moveItem = useCallback((key: string, to: number) => {
    const move = moveRowItem(baseRowRef.current, key, to);
    if (!move) return;
    setPendingMove({ key, to });
    backend
      .dockSetOrder(
        move.items.map((item) => item.key),
        move.pinnedCount,
      )
      .catch((error: unknown) => console.error("Cannot move the app", error));
  }, []);
  // The stacks, a group of folders as one icon, after the apps.
  const stackRow = useMemo(() => buildStackRow(dock?.stacks ?? []), [dock?.stacks]);
  const stackRowRef = useRef(stackRow);
  stackRowRef.current = stackRow;
  const groupSize = dock?.groupSize ?? 5;
  const moveAny = useCallback(
    (key: string, to: number) => {
      if (!key.startsWith("stack:") && !key.startsWith("stackgroup:")) return moveItem(key, to);
      const keys = moveStackItem(stackRowRef.current, key, to);
      if (keys) backend.dockSetStackOrder(keys).catch((error: unknown) => console.error("Cannot move the stack", error));
    },
    [moveItem],
  );
  const groupApps = useCallback((source: string, target: string) => {
    const done = source.startsWith("stack:") ? backend.dockGroupStacks(source, target) : backend.dockGroupApps(source, target);
    done.catch((error: unknown) => console.error("Cannot make the group", error));
  }, []);
  const openStackGroup = useCallback((group: string, anchorX: number) => {
    backend.dockOpenStackGroup(group, anchorX).catch((error: unknown) => console.error("Cannot open the group", error));
  }, []);
  // Previews standing on the dock: one piece with it, no rim or shadow between.
  const [previewsShown, setPreviewsShown] = useState(false);
  useBackendEvent<boolean>(BACKEND_EVENTS.dockPreviews, setPreviewsShown);
  // Folders dragged over the dock: a ghost stack shows where they would go.
  const [folderDrag, setFolderDrag] = useState(false);
  useBackendEvent<boolean>(BACKEND_EVENTS.dockFolderDrag, setFolderDrag);

  const stageRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const resetMagnification = useMagnification(rowRef, indicatorRef, animation.wave ? WAVE_RANGE : NO_WAVE_RANGE);
  useReportedWidth(rowRef, stageRef);
  useReportedIcons(rowRef, stageRef, row);
  useDockReorder(rowRef, { onMove: moveAny, onGroup: groupApps });
  useDockLabel(rowRef);
  const volume = useWheelVolume(stageRef, dock?.wheelVolume ?? true);
  const backdrop = refracts ? wallpaper : null;
  useAlignedBackdrop(backdropRef, backdrop);

  // Native menus only: the WebView's own (Reload, Inspect...) has no place here.
  useEffect(() => {
    const block = (event: Event) => event.preventDefault();
    document.addEventListener("contextmenu", block);
    return () => document.removeEventListener("contextmenu", block);
  }, []);

  // Shown once rendered (the window starts hidden): no flash of an empty
  // frame. A timer, not an animation frame: a hidden window draws no frames.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      backend.dockReady().catch((error: unknown) => console.error("Cannot show the dock", error));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  // Rust lets the pointer through again once it leaves the dock: the page
  // gets no "leave" of its own then.
  useBackendEvent<boolean>(BACKEND_EVENTS.dockHover, (hovered) => {
    if (!hovered) resetMagnification();
  });

  // The pill and the rim light glide to the active app.
  // An active app inside a group lights the group's icon.
  const activeApp = apps.find((app) => app.active);
  const activeId = activeApp ? (activeApp.group ? groupKey(activeApp.group) : activeApp.id) : null;
  useLayoutEffect(() => {
    const row = rowRef.current;
    const stage = stageRef.current;
    const indicator = indicatorRef.current;
    if (!row || !stage || !indicator) return;
    const place = () => {
      const item = activeId
        ? [...row.querySelectorAll<HTMLElement>("[data-app-id]")].find((element) => element.dataset.appId === activeId)
        : undefined;
      indicator.dataset.visible = String(Boolean(item));
      stage.dataset.hasActive = String(Boolean(item));
      if (!item) return;
      indicator.style.setProperty("--x", `${item.offsetLeft}px`);
      // The rim light is drawn across the whole stage: from its centre.
      const center = row.offsetLeft + item.offsetLeft + item.offsetWidth / 2 - stage.clientWidth / 2;
      stage.style.setProperty("--active-x", `${center}px`);
    };
    place();
    // The icons move when the row's size changes (the icon size, a button, a gap): the pill follows.
    const observer = new ResizeObserver(place);
    observer.observe(row);
    return () => observer.disconnect();
  }, [activeId, apps]);

  const openNewWindow = useCallback((id: string) => {
    backend.dockNewWindow(id).catch((error: unknown) => console.error("Cannot open a new window", error));
  }, []);

  const openGroup = useCallback((group: string, anchorX: number) => {
    backend.dockOpenGroup(group, anchorX).catch((error: unknown) => console.error("Cannot open the group", error));
  }, []);

  const openItemMenu = useCallback((kind: "stack" | "group" | "stackgroup", id: string, anchorX: number) => {
    backend.dockItemMenu(kind, id, anchorX).catch((error: unknown) => console.error("Cannot open the menu", error));
  }, []);

  const openStack = useCallback((index: number, anchorX: number) => {
    backend.dockOpenStack(index, anchorX).catch((error: unknown) => console.error("Cannot open the stack", error));
  }, []);

  const activate = useCallback((id: string) => {
    backend.dockActivate(id).catch((error: unknown) => console.error("Cannot switch to the app", error));
  }, []);

  const openStart = (event: MouseEvent) => {
    backend.dockOpenStart(centreOf(event.currentTarget)).catch((error: unknown) => console.error("Cannot open Start", error));
  };

  const openStartSecondary = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    backend.dockStartMenu(centreOf(event.currentTarget)).catch((error: unknown) => console.error("Cannot open the Start links", error));
  };

  const openDesktops = (event: MouseEvent) => {
    event.stopPropagation();
    backend.dockDesktops(centreOf(event.currentTarget)).catch((error: unknown) => console.error("Cannot list the desktops", error));
  };

  const openSettings = () => {
    backend.openSettings().catch((error: unknown) => console.error("Cannot open settings", error));
  };

  const openMenu = useCallback((id: string | null, anchorX: number) => {
    backend.dockContextMenu(id, anchorX).catch((error: unknown) => console.error("Cannot open the dock menu", error));
  }, []);

  const showPreviews = usePreviewHandoff(rowRef, Boolean(volume?.visible));

  // A press on the dock puts away whatever the popover shows.
  const closePopover = useCallback(() => {
    backend.dockPopoverClose(false).catch((error: unknown) => console.error("Cannot close the dock popover", error));
  }, []);

  return (
    <div
      ref={stageRef}
      className="dock-stage"
      data-revealed={revealed}
      data-size={dock?.iconSize ?? "medium"}
      data-bump={Boolean(volume?.visible)}
      data-attached={previewsShown}
      style={dockAnimationStyle(animation)}
    >
      <div className="dock-shape" aria-hidden="true">
        <div className="dock-rim dock-clip">
          <div className="dock-rim__light" />
        </div>
        <div className="dock-body dock-clip">
          {backdrop && <div ref={backdropRef} className="dock-body__backdrop" style={{ backgroundImage: `url("${backdrop}")` }} />}
          <div className="dock-body__surface" />
          <div className="dock-body__light" />
        </div>
      </div>

      <VolumeDock volume={volume} showPercent={dock?.volumePercent ?? true} />

      <div
        ref={rowRef}
        className="dock-row"
        role="toolbar"
        aria-label={t("dock.label")}
        onPointerDown={(event) => {
          if (event.button === 0) closePopover();
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          openMenu(null, event.clientX);
        }}
      >
        <div ref={indicatorRef} className="dock-indicator" data-visible="false" aria-hidden="true" />
        <button
          type="button"
          className="dock-item dock-item--start"
          data-dock-item=""
          aria-label={t("dock.start")}
          data-dock-label={t("dock.start")}
          onClick={openStart}
          // Start toggles its own panel: the dock's "press closes the popover" must not run first.
          onPointerDown={(event) => event.stopPropagation()}
          onContextMenu={openStartSecondary}
        >
          <span className="dock-item__icon">
            <StartGlyph />
          </span>
        </button>
        {dock?.showDesktops && (
          <button
            type="button"
            className="dock-item dock-item--system"
            data-dock-item=""
            aria-label={t("dock.desktops")}
            data-dock-label={t("dock.desktops")}
            onClick={openDesktops}
            onContextMenu={(event) => {
              event.preventDefault();
              openDesktops(event);
            }}
          >
            <span className="dock-item__icon">
              <DesktopsGlyph />
            </span>
          </button>
        )}
        {dock?.showSettingsButton && (
          <button
            type="button"
            className="dock-item dock-item--system"
            data-dock-item=""
            aria-label={t("dock.settings")}
            data-dock-label={t("dock.settings")}
            onClick={openSettings}
          >
            <span className="dock-item__icon">
              <SettingsGlyph />
            </span>
          </button>
        )}
        {row.length > 0 && <span className="dock-row__separator" aria-hidden="true" />}
        {row.map((item, index) => (
          <Fragment key={item.key}>
            {/* Pinned apps, then the others: a line between them, as after Start. */}
            {index > 0 && !item.pinned && row[index - 1]?.pinned && row[index - 1]?.gap !== "line" && (
              <span className="dock-row__separator" aria-hidden="true" />
            )}
            {item.group ? (
              <DockGroup
                item={item}
                showDots={showDots}
                showBadges={showBadges}
                indicator={dock?.runningIndicator ?? "dots"}
                onOpen={openGroup}
                onContextMenu={(group, anchorX) => openItemMenu("group", group, anchorX)}
                onPreview={showPreviews}
                previewsOpen={previewsShown}
                groupable={item.apps.length < groupSize}
              />
            ) : (
              item.apps[0] && (
                <DockItem
                  app={item.apps[0]}
                  showDots={showDots}
                  showBadges={showBadges}
                  indicator={dock?.runningIndicator ?? "dots"}
                  onActivate={activate}
                  onContextMenu={openMenu}
                  onPreview={showPreviews}
                  previewsOpen={previewsShown}
                  onNewWindow={openNewWindow}
                />
              )
            )}
            {/* A line or some room the user put after this icon. */}
            {item.gap === "line" && <span className="dock-row__separator" aria-hidden="true" />}
            {item.gap === "space" && <span className="dock-row__space" aria-hidden="true" />}
          </Fragment>
        ))}
        {dock && (dock.stacks.length > 0 || folderDrag) && (
          <>
            <span className="dock-row__separator" aria-hidden="true" />
            {stackRow.map((item) =>
              item.group ? (
                <DockStackGroup
                  key={item.key}
                  group={item.group}
                  stacks={item.stacks}
                  groupable={item.stacks.length < groupSize}
                  onOpen={openStackGroup}
                  onContextMenu={(group, anchorX) => openItemMenu("stackgroup", group, anchorX)}
                />
              ) : (
                item.stacks[0] && (
                  <DockStack
                    key={item.key}
                    stack={item.stacks[0]}
                    onOpen={(anchorX) =>
                      openStack(
                        dock.stacks.findIndex((stack) => stack.path === item.stacks[0]?.path),
                        anchorX,
                      )
                    }
                    onContextMenu={(anchorX) => openItemMenu("stack", item.stacks[0]?.path ?? "", anchorX)}
                  />
                )
              ),
            )}
            {folderDrag && (
              <span className="dock-item dock-item--ghost" aria-hidden="true">
                <span className="dock-item__icon">
                  <FolderPlus size={24} />
                </span>
              </span>
            )}
          </>
        )}
      </div>
    </div>
  );
}
