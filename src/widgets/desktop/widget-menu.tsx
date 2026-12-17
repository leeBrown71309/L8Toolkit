import {
  CalendarBlank,
  ChartDonut,
  Check,
  Clock,
  CloudSun,
  GearSix,
  type Icon,
  Lock,
  MinusCircle,
  RectangleDashed,
  SlidersHorizontal,
  SquaresFour,
  Translate,
  Trash,
} from "@phosphor-icons/react";
import { useLayoutEffect, useRef, useState } from "react";

import { useI18n } from "../../i18n/i18n-context";
import type { DesktopWidget, GroupItem, WidgetPart, WidgetSize } from "../../shared/types";
import { fontOf, WIDGET_FONTS } from "./layout/fonts";
import { designOf, partsOf, WIDGET_KINDS, type DesignInfo } from "./layout/widget-kinds";
import { Surface } from "./surface";

const PART_ICONS: Record<WidgetPart, Icon> = {
  date: CalendarBlank,
  seconds: Clock,
  weather: CloudSun,
  gauges: ChartDonut,
  translation: Translate,
};

const SCREEN_MARGIN = 8;
/** Size of one grid cell in the drawings of the sizes, when they all fit. */
const CELL_DRAWING_PX = 7.5;
/** The widest and the tallest a drawing gets. */
const DRAWING_WIDTH_PX = 34;
const DRAWING_HEIGHT_PX = 30;

export interface MenuPlace {
  widgetId: string;
  /** The app of the group that was right-clicked. */
  item: GroupItem | null;
  x: number;
  y: number;
}

interface WidgetMenuProps {
  widget: DesktopWidget;
  place: MenuPlace;
  /** Where the menu really is, once it has been fitted on the screen. */
  onPlaced: (rect: DOMRect) => void;
  /** The menu stays open: designs are compared by trying them. */
  onDesign: (design: DesignInfo) => void;
  onResize: (size: WidgetSize) => void;
  onChange: (patch: Partial<DesktopWidget>) => void;
  /** Same, and the menu stays open: what it shows and its font are tried too. */
  onTry: (patch: Partial<DesktopWidget>) => void;
  onEditGroup: () => void;
  onRemoveItem: (item: GroupItem) => void;
  onArrange: () => void;
  onSettings: () => void;
  onRemove: () => void;
}

/** Right-click on a widget: its design, its sizes, its own options, then the layout. */
export function WidgetMenu({
  widget,
  place,
  onPlaced,
  onDesign,
  onResize,
  onChange,
  onTry,
  onEditGroup,
  onRemoveItem,
  onArrange,
  onSettings,
  onRemove,
}: WidgetMenuProps) {
  const { t } = useI18n();
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number; origin: string } | null>(null);

  // Opens away from the edges, growing from the pointer.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const { offsetWidth: width, offsetHeight: height } = menu;
    const left = place.x + width > window.innerWidth - SCREEN_MARGIN ? place.x - width : place.x;
    const below = place.y + height <= window.innerHeight - SCREEN_MARGIN;
    const top = Math.max(SCREEN_MARGIN, below ? place.y : place.y - height);
    setPosition({ left, top, origin: `${left < place.x ? "100%" : "0"} ${below ? "0" : "100%"}` });
    onPlaced(new DOMRect(left, top, width, height));
  }, [place.x, place.y, widget.design, widget.size, widget.parts]);

  const { item } = place;
  const current = designOf(widget);
  const parts = partsOf(widget);
  const font = current.font && fontOf(widget.font, current.font);
  const translated = parts.some(({ part, shown }) => part === "translation" && shown);
  const widest = Math.max(...current.sizes.map(({ cells }) => cells[0]));
  const tallest = Math.max(...current.sizes.map(({ cells }) => cells[1]));
  const cell = Math.min(CELL_DRAWING_PX, DRAWING_WIDTH_PX / widest, DRAWING_HEIGHT_PX / tallest);
  return (
    <div
      ref={menuRef}
      className="desk-menu"
      role="menu"
      data-ready={position !== null}
      style={position ? { left: position.left, top: position.top, transformOrigin: position.origin } : undefined}
      onContextMenu={(event) => event.preventDefault()}
    >
      <Surface shape="floating" />
      <div className="desk-menu__designs" role="group" aria-label={t("desktop.design.label")}>
        {WIDGET_KINDS[widget.kind].designs.map((design) => (
          <button
            key={design.id}
            type="button"
            role="menuitemradio"
            aria-checked={design.id === current.id}
            className="desk-menu__design"
            onClick={() => onDesign(design)}
          >
            {t(design.labelKey)}
          </button>
        ))}
      </div>
      <div className="desk-menu__line" />
      <div className="desk-menu__sizes" role="group" aria-label={t("desktop.size.label")}>
        {current.sizes.map(({ size, cells, labelKey }) => (
          <button
            key={size}
            type="button"
            role="menuitemradio"
            aria-checked={size === widget.size}
            className="desk-menu__size"
            onClick={() => onResize(size)}
          >
            <i style={{ width: cells[0] * cell, height: cells[1] * cell }} />
            {t(labelKey)}
          </button>
        ))}
      </div>
      {(parts.length > 0 || font) && <div className="desk-menu__line" />}
      {parts.length > 0 && (
        <div className="desk-menu__parts" role="group" aria-label={t("desktop.part.label")}>
          {parts.map(({ part, shown }) => {
            const PartIcon = PART_ICONS[part];
            return (
              <button
                key={part}
                type="button"
                role="menuitemcheckbox"
                aria-checked={shown}
                className="desk-menu__part"
                onClick={() => onTry({ parts: { ...widget.parts, [part]: !shown } })}
              >
                <PartIcon size={14} weight={shown ? "fill" : "regular"} />
                {t(`desktop.part.${part}`)}
              </button>
            );
          })}
        </div>
      )}
      {translated && <p className="desk-menu__note">{t("desktop.part.translation.note")}</p>}
      {font && (
        <div className="desk-menu__fonts" role="group" aria-label={t("desktop.font.label")}>
          {WIDGET_FONTS.map(({ id, labelKey, family, weight }) => (
            <button
              key={id}
              type="button"
              role="menuitemradio"
              aria-checked={id === font.id}
              aria-label={t(labelKey)}
              title={t(labelKey)}
              className="desk-menu__font"
              style={{ fontFamily: family, fontWeight: weight }}
              onClick={() => onTry({ font: id })}
            >
              {widget.kind === "lyrics" ? "Aa" : "12"}
            </button>
          ))}
        </div>
      )}
      <div className="desk-menu__line" />
      {current.bare && (
        <Entry
          icon={RectangleDashed}
          label={t("desktop.menu.bare")}
          checked={widget.bare}
          onClick={() => onChange({ bare: !widget.bare })}
        />
      )}
      {widget.kind === "group" && (
        <>
          <Entry icon={SlidersHorizontal} label={t("desktop.menu.editGroup")} onClick={onEditGroup} />
          {item && (
            <Entry
              icon={MinusCircle}
              label={t("desktop.menu.removeItem", { name: item.name })}
              onClick={() => onRemoveItem(item)}
            />
          )}
        </>
      )}
      <Entry
        icon={Lock}
        label={t("desktop.menu.lock")}
        checked={widget.locked}
        onClick={() => onChange({ locked: !widget.locked })}
      />
      <div className="desk-menu__line" />
      <Entry icon={SquaresFour} label={t("desktop.menu.arrange")} onClick={onArrange} />
      <Entry icon={GearSix} label={t("desktop.menu.settings")} onClick={onSettings} />
      <Entry icon={Trash} label={t("desktop.menu.remove")} danger onClick={onRemove} />
    </div>
  );
}

interface EntryProps {
  icon: Icon;
  label: string;
  checked?: boolean;
  danger?: boolean;
  onClick: () => void;
}

function Entry({ icon: EntryIcon, label, checked, danger = false, onClick }: EntryProps) {
  return (
    <button
      type="button"
      role={checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={checked}
      className="desk-menu__entry"
      data-danger={danger || undefined}
      onClick={onClick}
    >
      <EntryIcon size={16} />
      <span className="desk-menu__label">{label}</span>
      {checked && <Check size={13} weight="bold" className="desk-menu__tick" />}
    </button>
  );
}
