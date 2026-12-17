import { ArrowCounterClockwise, Check, MinusCircle } from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { useI18n } from "../../../../../i18n/i18n-context";
import type { MessageKey } from "../../../../../i18n/messages/en";
import { WIDGET_KINDS } from "../../../../desktop/layout/widget-kinds";
import { choicesFor, isPanelKind, isSameWidget, type Slot, type SlotWidget } from "./start-slots";

/** Kept this far from the panel's edges. */
const EDGE_MARGIN = 10;

const PANEL_LABELS: Record<"apps" | "focus", MessageKey> = { apps: "launcher.pinned", focus: "launcher.focus" };

export interface PickerPlace {
  /** None: a right-click beside the widgets, with no empty place under it. */
  slot: Slot | null;
  /** Where the pointer was, in the grid's own px. */
  x: number;
  y: number;
}

interface FloatingMenuProps {
  place: PickerPlace;
  label: string;
  role?: "menu" | "dialog";
  onClose: () => void;
  children: ReactNode;
}

/** A small glass menu in the panel's grid, growing from the pointer; Escape or a press elsewhere closes it. */
function FloatingMenu({ place, label, role = "menu", onClose, children }: FloatingMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    const grid = menu?.offsetParent as HTMLElement | null;
    if (!menu || !grid) return;
    const left = Math.min(place.x, grid.clientWidth - menu.offsetWidth - EDGE_MARGIN);
    const top = Math.min(place.y, grid.clientHeight - menu.offsetHeight - EDGE_MARGIN);
    setPosition({ left: Math.max(EDGE_MARGIN, left), top: Math.max(EDGE_MARGIN, top) });
  }, [place.x, place.y]);

  useEffect(() => {
    const menu = menuRef.current;
    (menu?.querySelector<HTMLElement>("[aria-checked='true']") ?? menu?.querySelector("button"))?.focus({
      preventScroll: true,
    });
    const close = (event: PointerEvent) => {
      const target = event.target as Element;
      // An empty place's + opens its own menu in this one's stead: closing first would hide it from the click.
      if (!menuRef.current?.contains(target) && !target.closest?.(".dash-empty")) onClose();
    };
    window.addEventListener("pointerdown", close, true);
    return () => window.removeEventListener("pointerdown", close, true);
  }, [onClose]);

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    // The menu closes, not the Start panel.
    event.stopPropagation();
    onClose();
  };

  return (
    <div
      ref={menuRef}
      className="dash-picker launcher-glass"
      role={role}
      aria-label={label}
      data-ready={position !== null}
      style={position ?? undefined}
      onKeyDown={handleKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {children}
    </div>
  );
}

/** A choice's name, and its design when its kind has several. */
function describe({ kind, design }: SlotWidget): { name: MessageKey; detail: MessageKey | null } {
  if (isPanelKind(kind)) return { name: PANEL_LABELS[kind], detail: null };
  const { labelKey, designs } = WIDGET_KINDS[kind];
  const drawn = designs.find(({ id }) => id === design) ?? designs[0];
  return { name: labelKey, detail: designs.length > 1 ? drawn.labelKey : null };
}

interface SlotPickerProps {
  place: PickerPlace & { slot: Slot };
  /** Null: the place is empty. */
  current: SlotWidget | null;
  /** Null: empty the place. */
  onChoose: (widget: SlotWidget | null) => void;
  onClose: () => void;
}

/** Right-click on a widget of the panel, or on an empty place: what can stand there, or nothing. */
export function SlotPicker({ place, current, onChoose, onClose }: SlotPickerProps) {
  const { t } = useI18n();
  const title = t(current ? "launcher.widgets.choose" : "launcher.widgets.add");
  const changed = current === null || !isSameWidget(current, place.slot.widget);
  return (
    <FloatingMenu place={place} label={title} onClose={onClose}>
      <p className="dash-picker__title">{title}</p>
      <div className="dash-picker__list">
        {choicesFor(place.slot).map((choice) => {
          const checked = current !== null && isSameWidget(choice, current);
          const { name, detail } = describe(choice);
          return (
            <button
              key={`${choice.kind}-${choice.design}`}
              type="button"
              role="menuitemradio"
              aria-checked={checked}
              className="dash-picker__item"
              onClick={() => onChoose(choice)}
            >
              <span className="dash-picker__kind">{t(name)}</span>
              {detail && <span className="dash-picker__design">{t(detail)}</span>}
              {checked && <Check size={13} weight="bold" className="dash-picker__tick" />}
            </button>
          );
        })}
      </div>
      <div className="dash-picker__footer">
        {changed && (
          <button
            type="button"
            role="menuitem"
            className="dash-picker__item"
            onClick={() => onChoose(place.slot.widget)}
          >
            <ArrowCounterClockwise size={14} />
            <span className="dash-picker__kind">{t("launcher.widgets.reset")}</span>
          </button>
        )}
        {current && (
          <button
            type="button"
            role="menuitem"
            className="dash-picker__item dash-picker__remove"
            onClick={() => onChoose(null)}
          >
            <MinusCircle size={14} />
            <span className="dash-picker__kind">{t("launcher.widgets.remove")}</span>
          </button>
        )}
      </div>
    </FloatingMenu>
  );
}

interface PlacesMenuProps {
  place: PickerPlace;
  /** How many places are empty: shown in the grid meanwhile, each with its own button. */
  empty: number;
  onClose: () => void;
}

/** Right-click beside the widgets: where a widget can be added, or how to make room for one. */
export function PlacesMenu({ place, empty, onClose }: PlacesMenuProps) {
  const { t } = useI18n();
  return (
    <FloatingMenu place={place} label={t("launcher.widgets.add")} role="dialog" onClose={onClose}>
      <p className="dash-picker__title">{t("launcher.widgets.add")}</p>
      <p className="dash-picker__note">
        {t(empty > 0 ? "launcher.widgets.addHint" : "launcher.widgets.full")}
      </p>
    </FloatingMenu>
  );
}
