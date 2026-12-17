import {
  CalendarBlank,
  CaretDown,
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
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useI18n } from "../../i18n/i18n-context";
import { normalizeHex } from "../../shared/color";
import type { DesktopWidget, GroupItem, WidgetPart, WidgetSize } from "../../shared/types";
import { colorOf, CUSTOM_COLOR, hasColors, WIDGET_COLORS } from "./layout/colors";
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
  /** The page has the keyboard (in front); else typing a code first asks for it. */
  hasKeyboard: boolean;
  onNeedKeyboard: () => void;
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
  hasKeyboard,
  onNeedKeyboard,
  onEditGroup,
  onRemoveItem,
  onArrange,
  onSettings,
  onRemove,
}: WidgetMenuProps) {
  const { t } = useI18n();
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number; origin: string } | null>(null);
  const [designsOpen, setDesignsOpen] = useState(false);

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
  }, [place.x, place.y, widget.design, widget.size, widget.parts, designsOpen, widget.color]);

  const { item } = place;
  const current = designOf(widget);
  const parts = partsOf(widget);
  const font = current.font && fontOf(widget.font, current.font);
  const colored = hasColors(widget.kind);
  const color = colorOf(widget);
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
      <DesignSelect
        designs={WIDGET_KINDS[widget.kind].designs}
        current={current}
        open={designsOpen}
        onToggle={() => setDesignsOpen((open) => !open)}
        onDesign={(design) => {
          setDesignsOpen(false);
          onDesign(design);
        }}
      />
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
      {(parts.length > 0 || font || colored) && <div className="desk-menu__line" />}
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
      {colored && (
        <div className="desk-menu__colors" role="group" aria-label={t("desktop.color.label")}>
          <button
            type="button"
            role="menuitemradio"
            aria-checked={color === undefined}
            aria-label={t("desktop.color.own")}
            title={t("desktop.color.own")}
            className="desk-menu__color desk-menu__color--own"
            onClick={() => onTry({ color: "" })}
          />
          {WIDGET_COLORS.map(({ id, labelKey, value }) => (
            <button
              key={id}
              type="button"
              role="menuitemradio"
              aria-checked={id === color?.id}
              aria-label={t(labelKey)}
              title={t(labelKey)}
              className="desk-menu__color"
              style={{ background: value }}
              onClick={() => onTry({ color: id })}
            />
          ))}
          <button
            type="button"
            role="menuitemradio"
            aria-checked={color?.id === CUSTOM_COLOR}
            aria-label={t("desktop.color.custom")}
            title={t("desktop.color.custom")}
            className="desk-menu__color desk-menu__color--custom"
            style={color?.id === CUSTOM_COLOR ? { background: color.value } : undefined}
            onClick={() => onTry({ color: color?.id === CUSTOM_COLOR ? color.value : (color?.value ?? "#ffffff") })}
          />
        </div>
      )}
      {color?.id === CUSTOM_COLOR && (
        <CustomColor
          value={color.value}
          hasKeyboard={hasKeyboard}
          onNeedKeyboard={onNeedKeyboard}
          onChange={(hex) => onTry({ color: hex })}
        />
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

interface DesignSelectProps {
  designs: readonly DesignInfo[];
  current: DesignInfo;
  open: boolean;
  onToggle: () => void;
  onDesign: (design: DesignInfo) => void;
}

/** The kind's designs: one line showing the current one, the others unfolded on demand. */
function DesignSelect({ designs, current, open, onToggle, onDesign }: DesignSelectProps) {
  const { t } = useI18n();
  return (
    <div className="desk-menu__select" data-open={open}>
      <button
        type="button"
        className="desk-menu__select-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="desk-menu__select-label">{t("desktop.design.label")}</span>
        <span className="desk-menu__select-value">{t(current.labelKey)}</span>
        <CaretDown size={12} weight="bold" className="desk-menu__select-caret" />
      </button>
      <div className="desk-menu__select-fold">
        <div className="desk-menu__select-list" role="listbox" aria-label={t("desktop.design.label")} inert={!open}>
          {designs.map((design) => (
            <button
              key={design.id}
              type="button"
              role="option"
              aria-selected={design.id === current.id}
              className="desk-menu__option"
              onClick={() => onDesign(design)}
            >
              {t(design.labelKey)}
              {design.id === current.id && <Check size={12} weight="bold" className="desk-menu__tick" />}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

interface CustomColorProps {
  value: string;
  hasKeyboard: boolean;
  onNeedKeyboard: () => void;
  onChange: (hex: string) => void;
}

/** A colour of one's own: picked with the mouse, or typed as its code. */
function CustomColor({ value, hasKeyboard, onNeedKeyboard, onChange }: CustomColorProps) {
  const { t } = useI18n();
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const type = (next: string) => {
    setText(next);
    const hex = normalizeHex(next);
    if (hex && next.replace("#", "").length === 6) onChange(hex);
  };
  return (
    <div className="desk-menu__custom">
      <input
        type="color"
        className="desk-menu__custom-picker"
        aria-label={t("desktop.color.custom")}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <input
        type="text"
        className="desk-menu__custom-code"
        aria-label={t("desktop.color.code")}
        placeholder="#rrggbb"
        value={text}
        maxLength={7}
        spellCheck={false}
        autoComplete="off"
        // At the desktop's level the page has no keyboard: it comes in front first.
        onPointerDown={() => {
          if (!hasKeyboard) onNeedKeyboard();
        }}
        onChange={(event) => type(event.target.value)}
        onBlur={() => setText(normalizeHex(text) ?? value)}
      />
      {!hasKeyboard && <span className="desk-menu__custom-hint">{t("desktop.color.codeHint")}</span>}
    </div>
  );
}
