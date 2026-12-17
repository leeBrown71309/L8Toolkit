import { Lock, LockOpen, X } from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useRef, type MouseEvent, type PointerEvent, type RefObject } from "react";

import { useI18n } from "../../i18n/i18n-context";
import type { DesktopWidget } from "../../shared/types";
import { GroupView } from "./cards/group-view";
import { SizedView } from "./cards/widget-view";
import type { Box } from "./layout/grid";
import type { GroupMode } from "./layout/groups";
import { cellsOf, designOf, WIDGET_KINDS } from "./layout/widget-kinds";
import type { CardStage } from "./motion/card-stage";
import type { WidgetData } from "./use-readings";

interface DesktopCardProps {
  widget: DesktopWidget;
  box: Box;
  stage: CardStage;
  /** The card whose place follows the pointer (see use-card-gestures.ts). */
  drivenId: RefObject<string | null>;
  /** Cards are on screen: a new one is simply there, the first ones make an entrance. */
  shown: RefObject<boolean>;
  /** A new card flies from here (its tile in the gallery). */
  origin?: Box;
  data: WidgetData;
  wallpaper: string | null;
  /** What is written without a card: dark on a light wallpaper. */
  ink: "light" | "dark";
  open: boolean;
  /** Under an unfolded group: it steps back meanwhile. */
  behind: boolean;
  held: boolean;
  resizing: boolean;
  targeted: boolean;
  carriedTarget: string | null;
  onPointerDown: (widget: DesktopWidget, event: PointerEvent<HTMLElement>) => void;
  onContextMenu: (widget: DesktopWidget, event: MouseEvent<HTMLElement>) => void;
  onRemove: (id: string) => void;
  onLock: (id: string, locked: boolean) => void;
  onShowAll: (id: string) => void;
}

/** The unfolded group stays above its neighbours while it folds back. */
const CLOSING_MS = 320;

/** One widget: its card, and what it shows. The stage moves it; React never does. */
export function DesktopCard({
  widget,
  box,
  stage,
  drivenId,
  shown,
  origin,
  data,
  wallpaper,
  ink,
  open,
  behind,
  held,
  resizing,
  targeted,
  carriedTarget,
  onPointerDown,
  onContextMenu,
  onRemove,
  onLock,
  onShowAll,
}: DesktopCardProps) {
  const { t } = useI18n();
  const elementRef = useRef<HTMLDivElement>(null);
  const wallRef = useRef<HTMLDivElement>(null);
  const { id, kind, size } = widget;
  const name = kind === "group" && widget.name ? widget.name : t(WIDGET_KINDS[kind].labelKey);
  const mode: GroupMode = open ? "open" : size;
  const lone = kind === "group" && size === "small" && widget.items.length === 1 ? widget.items[0] : undefined;

  useLayoutEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    stage.attach(id, element, box, shown.current, origin);
    return () => stage.detach(id);
    // Attached once: later moves go through the effect below.
  }, [id, stage]);

  const hasWall = wallpaper !== null;
  useLayoutEffect(() => stage.setWall(id, wallRef.current), [id, stage, hasWall]);

  useLayoutEffect(() => {
    if (drivenId.current !== id) stage.moveTo(id, box);
  }, [id, stage, drivenId, box.x, box.y, box.w, box.h]);

  // Folding back, the card shrinks over its neighbours before it is below them again.
  const wasOpen = useRef(open);
  useEffect(() => {
    const element = elementRef.current;
    if (!element || wasOpen.current === open) return;
    wasOpen.current = open;
    if (open) return;
    element.dataset.closing = "true";
    const timer = window.setTimeout(() => delete element.dataset.closing, CLOSING_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  return (
    <div
      ref={elementRef}
      className="desk-card"
      role="group"
      aria-label={name}
      data-card={id}
      data-tile={cellsOf(widget)[1] === 1 && !open}
      data-open={open}
      data-behind={behind}
      data-held={held}
      data-resizing={resizing}
      data-target={targeted}
      data-locked={widget.locked}
      data-bare={widget.bare && designOf(widget).bare !== undefined && !open}
      data-glass={designOf(widget).glass}
      data-ink={ink}
      data-label={kind === "group" && size === "small" && !open ? (lone?.name ?? name) : undefined}
      onPointerDown={(event) => onPointerDown(widget, event)}
      onContextMenu={(event) => onContextMenu(widget, event)}
    >
      <div className="desk-card__lift">
        <div className="desk-card__clip">
          {wallpaper && (
            <div ref={wallRef} className="desk-card__wall" style={{ backgroundImage: `url("${wallpaper}")` }} />
          )}
          <div className="desk-card__tint" />
          <div className="desk-card__body">
            {kind === "group" ? (
              <GroupView
                name={name}
                items={widget.items}
                mode={mode}
                design={widget.design}
                carried={carriedTarget}
                onShowAll={() => onShowAll(id)}
              />
            ) : (
              <SizedView widget={widget} data={data} />
            )}
          </div>
        </div>
        <div className="desk-card__rim" />
      </div>
      <button
        type="button"
        data-edge
        className="desk-card__remove"
        aria-label={t("desktop.edit.remove", { name })}
        onClick={() => onRemove(id)}
      >
        <X size={11} weight="bold" />
      </button>
      <button
        type="button"
        data-edge
        className="desk-card__lock"
        aria-pressed={widget.locked}
        aria-label={t(widget.locked ? "desktop.edit.unlock" : "desktop.edit.lock", { name })}
        data-label={t(widget.locked ? "desktop.menu.unlock" : "desktop.menu.lock")}
        onClick={() => onLock(id, !widget.locked)}
      >
        {widget.locked ? <Lock size={12} weight="fill" /> : <LockOpen size={12} weight="bold" />}
      </button>
      <span data-grip className="desk-card__grip">
        <svg viewBox="0 0 34 34" aria-hidden="true">
          <path d="M31 7A24 24 0 0 1 7 31" />
        </svg>
      </span>
    </div>
  );
}
