import { ImageSquare, Plus } from "@phosphor-icons/react";
import { useCallback, useMemo, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";

import { useI18n } from "../../../../../i18n/i18n-context";
import { backend } from "../../../../../shared/backend";
import type {
  SearchResult,
  StartCenter,
  StartOverview,
  StartWidget,
  WeatherSettings,
  WidgetKind,
} from "../../../../../shared/types";
import { SizedView } from "../../../../desktop/cards/widget-view";
import { newWidget } from "../../../../desktop/layout/groups";
import { PITCH } from "../../../../desktop/layout/grid";
import type { Cells } from "../../../../desktop/layout/widget-kinds";
import { useWidgetData, type WidgetData } from "../../../../desktop/use-readings";
import { FocusCard } from "../activity-cards";
import { failed, openResult } from "../launcher-actions";
import { AppTile } from "../launcher-views";
import { ResultIcon } from "../result-icon";
import { PlacesMenu, SlotPicker, type PickerPlace } from "./slot-picker";
import type { StartImageState } from "./start-image";
import {
  choose,
  imageSlots,
  isPanelKind,
  slotAt,
  widgetIn,
  widgetSlots,
  type Place,
  type Slot,
  type SlotWidget,
} from "./start-slots";

import "../../../../desktop/desktop-cards.css";

/** Three rows of four with their names, or two rows of five bare icons. */
const APPS_WITH_NAMES = 12;
const APPS_AS_ICONS = 10;

/** The panel's clock shows the time and the date only. */
const NO_EXTRAS = { weather: false, gauges: false };

/** Between the panel's edge and its first cell (dashboard.css, --panel-padding). */
const PANEL_PADDING = 20;

function placed({ column, row }: Place, [columns, rows]: Cells): CSSProperties {
  return { gridColumn: `${column} / span ${columns}`, gridRow: `${row} / span ${rows}` };
}

/** Where the pointer is in the grid's own px, and on which cell. The panel may be zoomed down on small screens. */
function pointIn(grid: HTMLElement, event: MouseEvent): { x: number; y: number; cell: Place } {
  const bounds = grid.getBoundingClientRect();
  const zoom = bounds.width / grid.offsetWidth || 1;
  const x = (event.clientX - bounds.left) / zoom;
  const y = (event.clientY - bounds.top) / zoom;
  const cell = { column: Math.floor((x - PANEL_PADDING) / PITCH) + 1, row: Math.floor((y - PANEL_PADDING) / PITCH) + 1 };
  return { x, y, cell };
}

interface SlotCardProps {
  slot: Slot;
  widget: SlotWidget;
  overview: StartOverview;
  data: WidgetData;
  focusMinutes: number;
  onPick: (event: MouseEvent<HTMLElement>, slot: Slot) => void;
}

/** What stands in a place: a desktop widget in the panel's glass, the pinned apps or the focus card. */
function SlotCard({ slot, widget: { kind, design, size }, overview, data, focusMinutes, onPick }: SlotCardProps) {
  const pick = (event: MouseEvent<HTMLElement>) => onPick(event, slot);
  if (kind === "apps") {
    return (
      <AppsCard
        {...slot}
        apps={overview.frequent}
        named={slot.cells[1] >= 4}
        onContextMenu={pick}
      />
    );
  }
  if (kind === "focus") {
    return (
      <div className="dash-focus" style={placed(slot, slot.cells)} onContextMenu={pick}>
        <FocusCard focusMinutes={focusMinutes} />
      </div>
    );
  }
  const widget = newWidget(kind, size, { id: slot.id, design, bare: false });
  return (
    <section className="dash-card" style={placed(slot, slot.cells)} onContextMenu={pick}>
      <SizedView widget={widget} data={data} />
    </section>
  );
}

interface AppsCardProps extends Place {
  apps: SearchResult[];
  named: boolean;
  cells: Cells;
  onContextMenu: (event: MouseEvent<HTMLElement>) => void;
}

function AppsCard({ apps, named, cells, onContextMenu, ...place }: AppsCardProps) {
  const { t } = useI18n();
  let content: ReactNode = <p className="launcher-empty">{t("launcher.pinned.empty")}</p>;
  if (apps.length > 0) {
    content = named ? (
      <div className="dash-apps__grid">
        {apps.slice(0, APPS_WITH_NAMES).map((result) => (
          <AppTile key={result.id} result={result} />
        ))}
      </div>
    ) : (
      <div className="dash-apps__icons">
        {apps.slice(0, APPS_AS_ICONS).map((result) => (
          <button
            key={result.id}
            type="button"
            className="launcher-tile"
            aria-label={result.title}
            title={result.title}
            onClick={() => openResult(result)}
          >
            <ResultIcon result={result} size={36} />
          </button>
        ))}
      </div>
    );
  }
  return (
    <section
      className="dash-card dash-apps"
      data-named={named}
      aria-label={t("launcher.pinned")}
      style={placed(place, cells)}
      onContextMenu={onContextMenu}
    >
      {named && <h2 className="launcher-heading">{t("launcher.pinned")}</h2>}
      {content}
    </section>
  );
}

/** Why there is no picture behind the widgets (the scene draws the one there is). */
function MissingImage({ image }: { image: StartImageState }) {
  const { t } = useI18n();
  if (image.state === "ready" || image.state === "loading") return null;
  return (
    <div className="dash-image-empty">
      <ImageSquare size={30} weight="duotone" />
      <p>{t(image.state === "failed" ? "launcher.image.failed" : "launcher.image.none")}</p>
      <button
        type="button"
        className="dash-image-empty__button"
        onClick={() => backend.startOpenSettings().catch(failed("open the settings"))}
      >
        {t("launcher.image.choose")}
      </button>
    </div>
  );
}

type Menu = { kind: "slot"; place: PickerPlace & { slot: Slot } } | { kind: "places"; place: PickerPlace };

interface DashboardHomeProps {
  overview: StartOverview;
  center: StartCenter;
  /** The picture, read by the scene; null without one. */
  image: StartImageState | null;
  /** The places whose widget the user changed or took away. */
  chosen: readonly StartWidget[];
  onChoose: (chosen: StartWidget[]) => void;
  weather: WeatherSettings | undefined;
  focusMinutes: number;
}

/**
 * Widgets everywhere, or the user's picture with widgets on each side of it.
 * A right-click on a widget changes or removes it; beside them, it shows the
 * empty places, where one can be added.
 */
export function DashboardHome(props: DashboardHomeProps) {
  const { overview, center, image, chosen, onChoose, weather, focusMinutes } = props;
  const { t } = useI18n();
  const withImage = center === "image";
  const [menu, setMenu] = useState<Menu | null>(null);
  // A desktop PC has no battery: its drives take that place.
  const lastKind: WidgetKind = overview.system.battery ? "battery" : "storage";
  const slots = useMemo(() => (withImage ? imageSlots() : widgetSlots(lastKind)), [withImage, lastKind]);
  const filled = slots.map((slot) => ({ slot, widget: widgetIn(slot, chosen) }));
  const empty = filled.filter(({ widget }) => widget === null).map(({ slot }) => slot);
  // Only what is on the panel is read.
  const shownKinds = filled.flatMap(({ widget }) => (widget && !isPanelKind(widget.kind) ? [widget.kind] : []));
  const kindsKey = shownKinds.join();
  const kinds = useMemo(() => new Set<WidgetKind>(shownKinds), [kindsKey]);
  const data = useWidgetData({ kinds, clocks: NO_EXTRAS, translateTo: null, gallery: false, shown: true, weather });
  const close = useCallback(() => setMenu(null), []);

  const pickSlot = (event: MouseEvent<HTMLElement>, slot: Slot) => {
    event.preventDefault();
    event.stopPropagation();
    const grid = event.currentTarget.closest<HTMLElement>(".dash-grid");
    if (grid) setMenu({ kind: "slot", place: { slot, ...pointIn(grid, event) } });
  };
  // Beside the widgets: an empty place under the pointer is filled at once, else the empty places show.
  const pickBeside = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    const { x, y, cell } = pointIn(event.currentTarget, event);
    const slot = slotAt(empty, cell);
    setMenu(slot ? { kind: "slot", place: { slot, x, y } } : { kind: "places", place: { slot: null, x, y } });
  };

  const showsPlaces = menu?.kind === "places";
  const chosenPlace = menu?.kind === "slot" ? menu.place.slot.id : null;
  return (
    <div
      className="dash-grid"
      data-animated={(withImage && image?.picture?.animated) || undefined}
      onContextMenu={pickBeside}
    >
      {withImage && image && <MissingImage image={image} />}
      {filled.map(({ slot, widget }) =>
        widget ? (
          <SlotCard
            key={slot.id}
            slot={slot}
            widget={widget}
            overview={overview}
            data={data}
            focusMinutes={focusMinutes}
            onPick={pickSlot}
          />
        ) : (
          <button
            key={slot.id}
            type="button"
            className="dash-empty"
            data-shown={showsPlaces || chosenPlace === slot.id}
            style={placed(slot, slot.cells)}
            tabIndex={showsPlaces ? 0 : -1}
            aria-label={t("launcher.widgets.add")}
            onClick={(event) => pickSlot(event, slot)}
          >
            <Plus size={18} weight="bold" />
          </button>
        ),
      )}
      {menu?.kind === "slot" && (
        <SlotPicker
          place={menu.place}
          current={widgetIn(menu.place.slot, chosen)}
          onChoose={(widget: SlotWidget | null) => {
            onChoose(choose(chosen, menu.place.slot, widget));
            setMenu(null);
          }}
          onClose={close}
        />
      )}
      {menu?.kind === "places" && <PlacesMenu place={menu.place} empty={empty.length} onClose={close} />}
    </div>
  );
}
