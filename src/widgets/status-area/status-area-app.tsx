import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { useI18n } from "../../i18n/i18n-context";
import { useApplyAppearance, useSettingsSnapshot } from "../../shared/appearance";
import { backend, BACKEND_EVENTS } from "../../shared/backend";
import type { StatusAreaSettings, StatusItem } from "../../shared/types";
import { useBackendEvent } from "../../shared/use-backend-event";
import { useWallpaper } from "../dock/use-dock";
import { useStatusItems } from "./items/status-items";
import { levelForWheel } from "./level";
import { reorderShown } from "./status-order";
import { PageArrow } from "./status-controls";
import { pageCount, statusPage } from "./status-pages";
import { useStatusReorder } from "./use-status-reorder";
import {
  bodyBox,
  computeShape,
  drawnRects,
  panelWidth,
  PILL_HEIGHT,
  shapePath,
  type StatusMode,
} from "./status-geometry";
import { PanelOpenContext, runAction, useMinuteClock, useStatusSources } from "./use-status-area";

import "./status-area.css";

const FALLBACK_SETTINGS: StatusAreaSettings = {
  enabled: true,
  idleDisplay: "visible",
  items: ["tray", "bluetooth", "network", "sound", "battery", "clock"],
  batteryPercent: true,
  volumePercent: true,
  clockDate: false,
  nightLight: false,
  nightLightWarmth: 50,
  appearance: { theme: "dark", material: "solid", accent: "ember", customAccent: null, surfaceColor: null, compactFollowsTheme: false },
  showShape: true,
  glow: true,
};

/** Leaving the pill and its tongue for this long folds the tongue (crossing a gap does not). */
const FOLD_DELAY_MS = 160;

/** A dropped item shows in its new place at once; this long after, a guess Rust did not confirm is dropped. */
const PENDING_ORDER_MS = 1500;

interface Size {
  width: number;
  height: number;
}

/** Keeps `size` current with an element's border box (it changes with its content). */
function useMeasuredSize(ref: React.RefObject<HTMLElement | null>): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const width = Math.ceil(element.offsetWidth);
      const height = Math.ceil(element.offsetHeight);
      setSize((current) => (current.width === width && current.height === height ? current : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

function useWindowWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const update = () => setWidth(window.innerWidth);
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return width;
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
 * True a couple of frames after the window shows: the first render is the
 * folded shape, so the pill pours out of the screen's edge instead of popping in.
 */
function useEntrance(): boolean {
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);
  return entered;
}

function itemAt(target: EventTarget | Element | null): StatusItem | null {
  if (!(target instanceof Element)) return null;
  const item = target.closest<HTMLElement>("[data-status-item]");
  return (item?.dataset.statusItem as StatusItem | undefined) ?? null;
}

/**
 * The status area window: a pill hanging from the top-right edge of the
 * screen with the system's items. Resting on an item pours a tongue out of
 * the pill under it with the basics; moving along the pill slides the tongue
 * from item to item; a click pours the whole pill into a panel with the details.
 */
export function StatusAreaApp() {
  const { t } = useI18n();
  const snapshot = useSettingsSnapshot();
  const settings = snapshot?.settings.statusArea ?? FALLBACK_SETTINGS;
  const appearance = snapshot ? settings.appearance : undefined;
  useApplyAppearance(appearance, snapshot?.systemAccentColor ?? null);
  const refracts = appearance?.material === "mica" || appearance?.material === "acrylic";
  const wallpaper = useWallpaper(refracts);
  const backdrop = refracts ? wallpaper : null;
  // Hidden at rest, the pill folds into the edge (the notch has its own setting).
  const visibleAtRest = settings.idleDisplay !== "hidden";

  const { power, sound, network, tray, bluetooth, quick } = useStatusSources();
  const now = useMinuteClock();
  const [mode, setMode] = useState<StatusMode>("idle");
  const closePanel = useCallback(() => setMode("idle"), []);
  // An item dropped in a new place shows there at once; the saved order replaces the guess.
  const [pendingOrder, setPendingOrder] = useState<StatusItem[] | null>(null);
  useEffect(() => {
    setPendingOrder(null);
  }, [settings.items]);
  useEffect(() => {
    if (!pendingOrder) return;
    const timer = window.setTimeout(() => setPendingOrder(null), PENDING_ORDER_MS);
    return () => window.clearTimeout(timer);
  }, [pendingOrder]);
  const shownSettings = useMemo(
    () => (pendingOrder ? { ...settings, items: pendingOrder } : settings),
    [settings, pendingOrder],
  );
  const items = useStatusItems({
    settings: shownSettings,
    power,
    sound,
    network,
    tray,
    bluetooth,
    quick,
    now,
    closePanel,
  });

  const [hovered, setHovered] = useState<StatusItem | null>(null);
  const [panelItem, setPanelItem] = useState<StatusItem | null>(null);
  // Many items are shown a page at a time; the direction slides the new ones in.
  const [page, setPage] = useState(0);
  const [pageDirection, setPageDirection] = useState<"next" | "previous">("next");
  const shownPage = statusPage(items, page);
  // Items removed (settings changed): stay on a page that exists.
  const lastPage = pageCount(items.length) - 1;
  useEffect(() => {
    if (page > lastPage) setPage(lastPage);
  }, [page, lastPage]);
  const [anchorX, setAnchorX] = useState(0);
  const entered = useEntrance();
  // An item being carried keeps the pill out, even when it folds at rest: it folds after the drop.
  const [carrying, setCarrying] = useState(false);
  const present = entered && settings.enabled && (visibleAtRest || mode !== "idle" || carrying);

  const rowRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const foldTimer = useRef<number | undefined>(undefined);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const row = useMeasuredSize(rowRef);
  const summary = useMeasuredSize(summaryRef);
  const panel = useMeasuredSize(panelRef);
  const windowWidth = useWindowWidth();
  useAlignedBackdrop(backdropRef, backdrop);

  const shapeInput = { windowWidth, mode, present, pillContentWidth: row.width, anchorX, tongueContent: summary, panelHeight: panel.height };
  const shape = useMemo(() => computeShape(shapeInput), [windowWidth, mode, present, row.width, anchorX, summary, panel.height]);
  const path = useMemo(() => `path("${shapePath(shape)}")`, [shape]);

  // The tongue follows the hovered item (and the pill when items reflow).
  const anchorItem = mode === "panel" ? panelItem : hovered;
  useLayoutEffect(() => {
    const element = anchorItem
      ? rowRef.current?.querySelector<HTMLElement>(`[data-status-item="${anchorItem}"]`)
      : null;
    if (!element) return;
    const box = element.getBoundingClientRect();
    setAnchorX(box.left + box.width / 2);
  }, [anchorItem, row.width, items.length, page]);

  // Rust lets the pointer through everywhere but on what is drawn; folded
  // away, it watches the top edge above where the pill would be.
  const rects = useMemo(
    () => drawnRects(present ? shape : computeShape({ ...shapeInput, mode: "idle", present: true })),
    // shapeInput is rebuilt each render; its parts are the real dependencies.
    [present, shape, windowWidth, row.width, anchorX],
  );
  useEffect(() => {
    runAction(backend.statusAreaLayout(rects, mode === "panel", present), "report the status area's layout");
  }, [rects, mode, present]);

  // Shown once rendered (the window starts hidden). A timer, not an
  // animation frame: a hidden window draws no frames.
  useEffect(() => {
    const timer = window.setTimeout(() => runAction(backend.statusAreaReady(), "show the status area"), 0);
    return () => window.clearTimeout(timer);
  }, []);

  // Native menus only: the WebView's own (Reload, Inspect...) has no place here.
  useEffect(() => {
    const block = (event: Event) => event.preventDefault();
    document.addEventListener("contextmenu", block);
    return () => document.removeEventListener("contextmenu", block);
  }, []);

  const cancelFold = useCallback(() => {
    window.clearTimeout(foldTimer.current);
    foldTimer.current = undefined;
  }, []);

  const fold = useCallback(() => {
    cancelFold();
    if (modeRef.current !== "panel") setMode("idle");
  }, [cancelFold]);

  const scheduleFold = useCallback(() => {
    if (modeRef.current === "idle" || foldTimer.current !== undefined) return;
    foldTimer.current = window.setTimeout(fold, FOLD_DELAY_MS);
  }, [fold]);

  // Dragging an item along the pill puts it elsewhere; the order is saved with the settings.
  useStatusReorder(rowRef, {
    onStart: () => {
      cancelFold();
      setCarrying(true);
      if (modeRef.current === "hover") setMode("idle");
    },
    onEnd: () => setCarrying(false),
    onMove: (key, to) => {
      const next = reorderShown(settings.items, shownPage.items.map((view) => view.key), key, to);
      if (!next) return;
      setPendingOrder(next);
      runAction(backend.statusAreaSetItems(next), "move the status item");
    },
  });

  const hoverItem = useCallback(
    (item: StatusItem) => {
      cancelFold();
      if (modeRef.current === "panel") return;
      setHovered(item);
      setMode("hover");
    },
    [cancelFold],
  );

  useEffect(() => () => window.clearTimeout(foldTimer.current), []);

  // The wheel over the speaker turns the volume, like the taskbar's.
  const outputRef = useRef(sound?.output ?? null);
  outputRef.current = sound?.output ?? null;
  useEffect(() => {
    const rowElement = rowRef.current;
    if (!rowElement) return;
    const turn = (event: WheelEvent) => {
      const output = outputRef.current;
      if (itemAt(event.target) !== "sound" || !output) return;
      event.preventDefault();
      runAction(backend.statusAreaSetVolume("output", levelForWheel(output.volume, event.deltaY)), "change the volume");
    };
    rowElement.addEventListener("wheel", turn, { passive: false });
    return () => rowElement.removeEventListener("wheel", turn);
  }, []);

  // Rust made the window take the pointer ([x, y]: where it is) or gave it back (null).
  useBackendEvent<[number, number] | null>(BACKEND_EVENTS.statusHover, (point) => {
    if (!point) {
      fold();
      return;
    }
    // Pushed against the top edge (hidden at rest): the item under it, in the pill's middle.
    const item = itemAt(document.elementFromPoint(point[0], Math.max(point[1], PILL_HEIGHT / 2)));
    if (item) hoverItem(item);
  });

  // A press anywhere else: the panel folds back.
  useBackendEvent<null>(BACKEND_EVENTS.statusDismiss, () => {
    cancelFold();
    setMode("idle");
  });

  const onPointerMove = (event: React.PointerEvent) => {
    // An item being carried opens no tongue.
    if (rowRef.current?.dataset.reordering) return;
    const item = itemAt(event.target);
    if (item) {
      hoverItem(item);
      return;
    }
    const target = event.target as Element;
    // The pill between items, the tongue, the panel: still "on" it.
    if (target.closest(".status-row, .status-summary, .status-panel__frame")) cancelFold();
    else scheduleFold();
  };

  const toggleItem = (item: StatusItem) => {
    cancelFold();
    if (mode === "panel" && panelItem === item) {
      setHovered(item);
      setMode("hover");
      return;
    }
    setPanelItem(item);
    setMode("panel");
  };

  // Another page: whatever the old one had open folds, the new items slide in.
  const turnPage = (step: -1 | 1) => {
    cancelFold();
    setMode("idle");
    setPageDirection(step > 0 ? "next" : "previous");
    setPage((current) => Math.max(0, Math.min(lastPage, current + step)));
  };

  const hoveredView = items.find((view) => view.key === hovered);
  const panelView = items.find((view) => view.key === panelItem);

  // A vanished item (setting changed, battery removed) takes its tongue or panel with it.
  useEffect(() => {
    if (mode === "hover" && !hoveredView) setMode("idle");
    if (mode === "panel" && !panelView) setMode("idle");
  }, [mode, hoveredView, panelView]);

  const tongueCentre = shape.tongue ? (shape.tongue.left + shape.tongue.right) / 2 : anchorX;
  const stageStyle = {
    "--pill-h": `${PILL_HEIGHT}px`,
    "--pill-left": `${shape.pillLeft}px`,
    "--pill-right-gap": `${windowWidth - shape.pillRight}px`,
    "--summary-x": `${mode === "hover" ? tongueCentre : anchorX}px`,
  } as CSSProperties;
  const panelBox = mode === "panel" ? bodyBox(shape) : null;

  return (
    <div
      className="status-stage"
      data-mode={mode}
      data-present={present}
      data-shape={settings.showShape}
      data-glow={settings.showShape && settings.glow}
      style={stageStyle}
      onPointerMove={onPointerMove}
      onPointerLeave={scheduleFold}
      onPointerDown={(event) => {
        // Rust lets presses beside the shape through to other apps; one that
        // reaches the page anyway (the browser preview) folds the panel too.
        const target = event.target as Element;
        if (mode === "panel" && !target.closest(".status-row, .status-panel__frame")) setMode("idle");
      }}
    >
      <div
        className="status-shadow"
        aria-hidden="true"
        style={
          panelBox ? { left: panelBox.left, width: panelBox.right - panelBox.left, height: panelBox.bottom } : undefined
        }
      />
      <svg className="status-body" aria-hidden="true">
        <defs>
          <linearGradient id="status-edge" x1="0" y1="0" x2="0" y2={PILL_HEIGHT} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="var(--idle-edge-light)" stopOpacity="0" />
            <stop offset="0.55" stopColor="var(--idle-edge-light)" stopOpacity="0.35" />
            <stop offset="1" stopColor="var(--idle-edge-light)" stopOpacity="1" />
          </linearGradient>
        </defs>
        <path className="status-body__fill" style={{ d: path } as CSSProperties} />
        <path className="status-body__edge" style={{ d: path } as CSSProperties} />
      </svg>
      <div className="status-surface" aria-hidden="true" style={{ clipPath: path }}>
        {backdrop && <div ref={backdropRef} className="status-backdrop" style={{ backgroundImage: `url("${backdrop}")` }} />}
        <div className="status-surface__tint" />
      </div>

      <div
        ref={rowRef}
        className="status-row"
        role="toolbar"
        aria-label={t("status.label")}
        data-page-direction={pageDirection}
      >
        {shownPage.hasPrevious && (
          <button
            type="button"
            className="status-item status-item--page"
            aria-label={t("status.page.previous")}
            onClick={() => turnPage(-1)}
          >
            <PageArrow direction="previous" />
          </button>
        )}
        {shownPage.items.map((view) => (
          <button
            key={view.key}
            type="button"
            className="status-item"
            data-status-item={view.key}
            data-current={(mode === "panel" ? panelItem : mode === "hover" ? hovered : null) === view.key || undefined}
            aria-label={view.label}
            aria-expanded={mode === "panel" && panelItem === view.key}
            onClick={() => toggleItem(view.key)}
          >
            {view.pill}
          </button>
        ))}
        {shownPage.hasNext && (
          <button
            type="button"
            className="status-item status-item--page"
            aria-label={t("status.page.next")}
            onClick={() => turnPage(1)}
          >
            <PageArrow direction="next" />
          </button>
        )}
      </div>

      <div ref={summaryRef} className="status-summary" aria-live="polite">
        {hoveredView && (
          <div key={hoveredView.key} className="status-summary__content">
            {hoveredView.summary}
          </div>
        )}
      </div>

      <div className="status-panel" style={{ clipPath: path }} inert={mode !== "panel"}>
        <div ref={panelRef} className="status-panel__frame" style={{ width: panelWidth(windowWidth, row.width) }}>
          {panelView && (
            <PanelOpenContext.Provider value={mode === "panel"}>
              <div key={panelView.key} className="status-panel__content">
                <h2 className="status-panel__title">{panelView.title}</h2>
                {panelView.panel}
              </div>
            </PanelOpenContext.Provider>
          )}
        </div>
      </div>
    </div>
  );
}
