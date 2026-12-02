import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";

import { useI18n } from "../../i18n/i18n-context";
import type { RunningIndicator, DockApp } from "../../shared/types";
import { useShellIcon } from "../../shared/use-shell-icon";
import { DockBadge } from "./dock-badge";

/** Dots under an app: one per window, up to this many. */
const MAX_WINDOW_DOTS = 3;
/** A launched app bounces until its first window shows, at most this long. */
const LAUNCH_BOUNCE_MS = 3000;
/** Resting this long on a running app shows its window previews. */
const PREVIEW_DELAY_MS = 420;
/** The same, when another app's previews are already showing. */
const PREVIEW_SWITCH_DELAY_MS = 60;

/** The horizontal centre of an element, in the dock window (CSS px). */
function centreOf(element: Element): number {
  const box = element.getBoundingClientRect();
  return box.left + box.width / 2;
}

interface DockItemProps {
  app: DockApp;
  showDots: boolean;
  /** A number or a dot on the icon when the app has something to tell. */
  showBadges: boolean;
  /** How the open windows are marked under the icon. */
  indicator: RunningIndicator;
  onActivate: (id: string) => void;
  /** Right-click: the app's menu, above `anchorX` (the icon's centre). */
  onContextMenu: (id: string, anchorX: number) => void;
  onPreview: (id: string, anchorX: number) => void;
  /** Some app's previews are on screen. */
  previewsOpen: boolean;
  /** Middle click: a new window of the app. */
  onNewWindow: (id: string) => void;
}

/** One app of the dock: its real icon, and a dot per open window. */
export function DockItem({
  app,
  showDots,
  showBadges,
  indicator,
  onActivate,
  onContextMenu,
  onPreview,
  previewsOpen,
  onNewWindow,
}: DockItemProps) {
  const { t } = useI18n();
  const icon = useShellIcon(app.executable);
  const running = app.windows.length > 0;
  const minimized = running && app.windows.every((window) => window.minimized);
  const [launching, setLaunching] = useState(false);
  const previewTimerRef = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(previewTimerRef.current), []);
  const label = running ? t("dock.app", { name: app.name, count: String(app.windows.length) }) : app.name;

  // The bounce stops as soon as the app's window is there.
  useEffect(() => {
    if (!launching) return;
    if (running) {
      setLaunching(false);
      return;
    }
    const timer = window.setTimeout(() => setLaunching(false), LAUNCH_BOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [launching, running]);

  const handleClick = () => {
    if (!running) setLaunching(true);
    onActivate(app.id);
  };

  const handleContextMenu = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    window.clearTimeout(previewTimerRef.current);
    onContextMenu(app.id, centreOf(event.currentTarget));
  };

  const handlePointerEnter = (event: MouseEvent) => {
    if (!running) return;
    const target = event.currentTarget;
    window.clearTimeout(previewTimerRef.current);
    // Previews already up: the next app's follow the pointer almost at once.
    const delay = previewsOpen ? PREVIEW_SWITCH_DELAY_MS : PREVIEW_DELAY_MS;
    previewTimerRef.current = window.setTimeout(() => onPreview(app.id, centreOf(target)), delay);
  };

  return (
    <button
      type="button"
      className="dock-item"
      data-dock-item=""
      data-app-id={app.id}
      data-reorder-key={app.id}
      data-reorder-zone="apps"
      data-groupable="true"
      data-active={app.active}
      data-running={running}
      data-minimized={minimized}
      data-launching={launching}
      aria-current={app.active ? "true" : undefined}
      aria-label={label}
      // A running app's name is in its previews; the others get a floating label.
      data-dock-label={running ? undefined : app.name}
      onClick={handleClick}
      onContextMenu={handleContextMenu}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={() => window.clearTimeout(previewTimerRef.current)}
      onPointerDown={(event) => {
        window.clearTimeout(previewTimerRef.current);
        // The middle button would start the browser's autoscroll.
        if (event.button === 1) event.preventDefault();
      }}
      onAuxClick={(event) => {
        if (event.button !== 1) return;
        event.preventDefault();
        window.clearTimeout(previewTimerRef.current);
        onNewWindow(app.id);
      }}
    >
      <span className="dock-item__icon">
        {icon ? (
          <img src={icon} alt="" draggable={false} />
        ) : (
          <span className="dock-item__fallback" aria-hidden="true">
            {app.name.slice(0, 1).toUpperCase()}
          </span>
        )}
      </span>
      {showBadges && <DockBadge count={app.badge} attention={app.attention} />}
      {showDots && running && (
        <span className="dock-item__dots" data-style={indicator} aria-hidden="true">
          {indicator === "line" ? (
            <span
              className="dock-item__dot"
              style={{ "--windows": Math.min(app.windows.length, MAX_WINDOW_DOTS) } as CSSProperties}
            />
          ) : (
            Array.from({ length: Math.min(app.windows.length, MAX_WINDOW_DOTS) }, (_, index) => (
              <span key={index} className="dock-item__dot" />
            ))
          )}
        </span>
      )}
    </button>
  );
}
