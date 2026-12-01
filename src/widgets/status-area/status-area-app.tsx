import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { useI18n } from "../../i18n/i18n-context";
import { useApplyAppearance, useSettingsSnapshot } from "../../shared/appearance";
import { backend, BACKEND_EVENTS } from "../../shared/backend";
import type { StatusAreaSettings, StatusItem } from "../../shared/types";
import { useBackendEvent } from "../../shared/use-backend-event";
import { useWallpaper } from "../dock/use-dock";
import { useStatusItems } from "./items/status-items";
import {
  computeGeometry,
  drawnRects,
  geometryStyle,
  panelWidth,
  PILL_HEIGHT,
  type StatusMode,
} from "./status-geometry";
import { levelForWheel } from "./level";
import { PanelOpenContext, runAction, useMinuteClock, useStatusSources } from "./use-status-area";

import "./status-area.css";

const FALLBACK_SETTINGS: StatusAreaSettings = {
  enabled: true,
  items: ["tray", "network", "sound", "battery", "clock"],
  batteryPercent: true,
  clockDate: false,
};

/** Leaving the pill and its tongue for this long folds the tongue (crossing a gap does not). */
const FOLD_DELAY_MS = 160;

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

function itemAt(target: EventTarget | Element | null): StatusItem | null {
  if (!(target instanceof Element)) return null;
  const item = target.closest<HTMLElement>("[data-status-item]");
  return (item?.dataset.statusItem as StatusItem | undefined) ?? null;
}

/**
 * The status area window: a black pill hanging from the top-right edge of
 * the screen with the system's items. Resting on an item drops a tongue
 * under it with the basics; moving along the pill slides the tongue from
 * item to item; a click pours the pill into a panel with the details.
 */
export function StatusAreaApp() {
  const { t } = useI18n();
  const snapshot = useSettingsSnapshot();
  const settings = snapshot?.settings.statusArea ?? FALLBACK_SETTINGS;
  // It belongs to the notch's family: same theme, material and accent.
  const appearance = snapshot?.settings.appearance;
  useApplyAppearance(appearance, snapshot?.systemAccentColor ?? null);
  const refracts = appearance?.material === "mica" || appearance?.material === "acrylic";
  const wallpaper = useWallpaper(refracts);
  const backdrop = refracts ? wallpaper : null;

  const { power, sound } = useStatusSources();
  const now = useMinuteClock();
  const items = useStatusItems({ settings, power, sound, now });

  const [mode, setMode] = useState<StatusMode>("idle");
  const [hovered, setHovered] = useState<StatusItem | null>(null);
  const [panelItem, setPanelItem] = useState<StatusItem | null>(null);
  const [anchorX, setAnchorX] = useState(0);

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

  const geometry = useMemo(
    () =>
      computeGeometry({
        windowWidth,
        mode,
        pillContentWidth: row.width,
        anchorX,
        tongueContent: summary,
        panelHeight: panel.height,
      }),
    [windowWidth, mode, row.width, anchorX, summary, panel.height],
  );

  // The tongue follows the hovered item (and the pill when items reflow).
  const anchorItem = mode === "panel" ? panelItem : hovered;
  useLayoutEffect(() => {
    const element = anchorItem
      ? rowRef.current?.querySelector<HTMLElement>(`[data-status-item="${anchorItem}"]`)
      : null;
    if (!element) return;
    const box = element.getBoundingClientRect();
    setAnchorX(box.left + box.width / 2);
  }, [anchorItem, row.width, items.length]);

  // Rust lets the pointer through everywhere but on what is drawn.
  const rects = useMemo(() => drawnRects(geometry), [geometry]);
  useEffect(() => {
    runAction(backend.statusAreaLayout(rects, mode === "panel"), "report the status area's layout");
  }, [rects, mode]);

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
    const item = itemAt(document.elementFromPoint(point[0], point[1]));
    if (item) hoverItem(item);
  });

  // A press anywhere else: the panel folds back.
  useBackendEvent<null>(BACKEND_EVENTS.statusDismiss, () => {
    cancelFold();
    setMode("idle");
  });

  const onPointerMove = (event: React.PointerEvent) => {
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

  const hoveredView = items.find((view) => view.key === hovered);
  const panelView = items.find((view) => view.key === panelItem);

  // A vanished item (setting changed, battery removed) takes its tongue or panel with it.
  useEffect(() => {
    if (mode === "hover" && !hoveredView) setMode("idle");
    if (mode === "panel" && !panelView) setMode("idle");
  }, [mode, hoveredView, panelView]);

  const stageStyle = { ...geometryStyle(geometry), "--pill-h": `${PILL_HEIGHT}px` } as CSSProperties;

  return (
    <div
      className="status-stage"
      data-mode={mode}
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
      <div className="status-shape" aria-hidden="true">
        <div className="status-shadow" />
        <div className="status-shoulder status-shoulder--left" />
        <div className="status-shoulder status-shoulder--right" />
        <div className="status-layer status-layer--pill" />
        <div className="status-layer status-layer--tongue" />
        <div className="status-fillet status-fillet--left" />
        <div className="status-fillet status-fillet--right" />
        <div className="status-layer status-layer--surface">
          {backdrop && <div ref={backdropRef} className="status-backdrop" style={{ backgroundImage: `url("${backdrop}")` }} />}
          <div className="status-surface" />
        </div>
      </div>

      <div className="status-title" aria-hidden={mode !== "panel"}>
        {panelView?.title}
      </div>

      <div ref={rowRef} className="status-row" role="toolbar" aria-label={t("status.label")}>
        {items.map((view) => (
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
      </div>

      <div ref={summaryRef} className="status-summary" aria-live="polite">
        {hoveredView && (
          <div key={hoveredView.key} className="status-summary__content">
            {hoveredView.summary}
          </div>
        )}
      </div>

      <div className="status-panel" inert={mode !== "panel"}>
        <div ref={panelRef} className="status-panel__frame" style={{ width: panelWidth(windowWidth, row.width) }}>
          {panelView && (
            <PanelOpenContext.Provider value={mode === "panel"}>
              <div key={panelView.key} className="status-panel__content">
                {panelView.panel}
              </div>
            </PanelOpenContext.Provider>
          )}
        </div>
      </div>
    </div>
  );
}
