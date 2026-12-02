import { useRef, type CSSProperties, type MouseEvent } from "react";

import { useI18n } from "../../i18n/i18n-context";
import type { RunningIndicator } from "../../shared/types";
import { useShellIcon } from "../../shared/use-shell-icon";
import { DockBadge } from "./dock-badge";
import type { RowItem } from "./row";

/** At most this many window dots under the icon, as for an app. */
const MAX_WINDOW_DOTS = 3;
/** Resting this long on a group with open windows shows their previews. */
const PREVIEW_DELAY_MS = 420;
/** The same, when previews are already showing. */
const PREVIEW_SWITCH_DELAY_MS = 60;
/** How many of a group's apps its icon shows. */
const TILE_ICONS = 4;

function centreOf(element: Element): number {
  const box = element.getBoundingClientRect();
  return box.left + box.width / 2;
}

function TileIcon({ executable, name }: { executable: string | null; name: string }) {
  const icon = useShellIcon(executable);
  return icon ? (
    <img className="dock-group__icon" src={icon} alt="" draggable={false} />
  ) : (
    <span className="dock-group__icon dock-group__icon--fallback" aria-hidden="true">
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

interface DockGroupProps {
  /** A group's item of the row (see row.ts). */
  item: RowItem;
  showDots: boolean;
  showBadges: boolean;
  indicator: RunningIndicator;
  /** A click: the group's small dock opens above `anchorX`. */
  onOpen: (group: string, anchorX: number) => void;
  /** Right-click: the group's menu. */
  onContextMenu: (group: string, anchorX: number) => void;
  /** Resting on it: the previews of all its windows, merged. */
  onPreview: (key: string, anchorX: number) => void;
  /** Some previews are on screen. */
  previewsOpen: boolean;
  /** The group holds fewer apps than it may: another can join it. */
  groupable: boolean;
}

/**
 * Several apps kept together as one icon of the dock, like a folder on a
 * phone: a tile of their icons. A click opens a small dock of them; resting
 * on it, when some of them have windows, shows the previews of all those windows.
 */
export function DockGroup({
  item,
  showDots,
  showBadges,
  indicator,
  onOpen,
  onContextMenu,
  onPreview,
  previewsOpen,
  groupable,
}: DockGroupProps) {
  const { t } = useI18n();
  const previewTimerRef = useRef<number | undefined>(undefined);
  const group = item.group ?? "";
  const windows = item.apps.reduce((sum, app) => sum + app.windows.length, 0);
  const running = windows > 0;
  const active = item.apps.some((app) => app.active);
  const names = item.apps.map((app) => app.name).join(", ");

  const handlePointerEnter = (event: MouseEvent) => {
    if (!running) return;
    const target = event.currentTarget;
    window.clearTimeout(previewTimerRef.current);
    const delay = previewsOpen ? PREVIEW_SWITCH_DELAY_MS : PREVIEW_DELAY_MS;
    previewTimerRef.current = window.setTimeout(() => onPreview(item.key, centreOf(target)), delay);
  };

  return (
    <button
      type="button"
      className="dock-item dock-item--group"
      data-dock-item=""
      data-app-id={item.key}
      data-reorder-key={item.key}
      data-reorder-zone="apps"
      data-groupable={groupable}
      data-active={active}
      data-running={running}
      aria-label={t("dockGroup.label", { names })}
      data-dock-label={running ? undefined : names}
      onClick={(event) => onOpen(group, centreOf(event.currentTarget))}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        window.clearTimeout(previewTimerRef.current);
        onContextMenu(group, centreOf(event.currentTarget));
      }}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={() => window.clearTimeout(previewTimerRef.current)}
      onPointerDown={() => window.clearTimeout(previewTimerRef.current)}
    >
      <span className="dock-item__icon">
        <span className="dock-group__tile" aria-hidden="true">
          {item.apps.slice(0, TILE_ICONS).map((app) => (
            <TileIcon key={app.id} executable={app.executable} name={app.name} />
          ))}
        </span>
      </span>
      {showBadges && <DockBadge count={item.badge} attention={item.attention} />}
      {showDots && running && (
        <span className="dock-item__dots" data-style={indicator} aria-hidden="true">
          {indicator === "line" ? (
            <span className="dock-item__dot" style={{ "--windows": Math.min(windows, MAX_WINDOW_DOTS) } as CSSProperties} />
          ) : (
            Array.from({ length: Math.min(windows, MAX_WINDOW_DOTS) }, (_, index) => (
              <span key={index} className="dock-item__dot" />
            ))
          )}
        </span>
      )}
    </button>
  );
}
