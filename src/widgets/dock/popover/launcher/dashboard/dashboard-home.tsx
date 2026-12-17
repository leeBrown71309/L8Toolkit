import { ImageSquare } from "@phosphor-icons/react";
import { useMemo, type CSSProperties, type ReactNode } from "react";

import { useI18n } from "../../../../../i18n/i18n-context";
import { backend } from "../../../../../shared/backend";
import type {
  SearchResult,
  StartCenter,
  StartOverview,
  WeatherSettings,
  WidgetKind,
  WidgetSize,
} from "../../../../../shared/types";
import { SizedView } from "../../../../desktop/cards/widget-view";
import { newWidget } from "../../../../desktop/layout/groups";
import { cellsOf, type Cells } from "../../../../desktop/layout/widget-kinds";
import { useWidgetData, type WidgetData } from "../../../../desktop/use-readings";
import { FocusCard } from "../activity-cards";
import { failed, openResult } from "../launcher-actions";
import { AppTile } from "../launcher-views";
import { ResultIcon } from "../result-icon";
import { useStartImage, type StartImageState } from "./start-image";
import { StartPicture } from "./start-picture";

import "../../../../desktop/desktop-cards.css";

/** Three rows of four with their names, or two rows of five bare icons. */
const APPS_WITH_NAMES = 12;
const APPS_AS_ICONS = 10;

/** The panel's clock shows the time and the date only. */
const NO_EXTRAS = { weather: false, gauges: false };

/** A cell of the panel's grid, from 1 as CSS counts. */
interface Place {
  column: number;
  row: number;
}

function placed({ column, row }: Place, [columns, rows]: Cells): CSSProperties {
  return { gridColumn: `${column} / span ${columns}`, gridRow: `${row} / span ${rows}` };
}

interface WidgetCardProps extends Place {
  kind: WidgetKind;
  size: WidgetSize;
  design?: string;
  data: WidgetData;
}

/** A desktop widget, at home in the panel: the same drawing, the panel's glass. */
function WidgetCard({ kind, size, design = "", data, ...place }: WidgetCardProps) {
  const widget = newWidget(kind, size, { id: kind, design, bare: false });
  return (
    <section className="dash-card" style={placed(place, cellsOf(widget))}>
      <SizedView widget={widget} data={data} />
    </section>
  );
}

function AppsCard({ apps, named, ...place }: Place & { apps: SearchResult[]; named: boolean }) {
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
      style={placed(place, named ? [4, 4] : [4, 2])}
    >
      {named && <h2 className="launcher-heading">{t("launcher.pinned")}</h2>}
      {content}
    </section>
  );
}

/** The user's picture behind the widgets, or why there is none. */
function CenterImage({ image, scale }: { image: StartImageState; scale: number }) {
  const { t } = useI18n();
  if (image.state === "ready") return <StartPicture picture={image.picture} scale={scale} />;
  if (image.state === "loading") return null;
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

interface DashboardHomeProps {
  overview: StartOverview;
  center: StartCenter;
  imagePath: string | null;
  /** Percent. */
  imageScale: number;
  weather: WeatherSettings | undefined;
  focusMinutes: number;
}

/** Widgets everywhere, or the user's picture with widgets on each side of it. */
export function DashboardHome(props: DashboardHomeProps) {
  const { overview, center, imagePath, imageScale, weather, focusMinutes } = props;
  const withImage = center === "image";
  const image = useStartImage(withImage ? imagePath : null);
  // A desktop PC has no battery: its drives take that place.
  const lastKind: WidgetKind = overview.system.battery ? "battery" : "storage";
  // Only what is on the panel is read.
  const kinds = useMemo(
    () => new Set<WidgetKind>(withImage ? ["music", "weather"] : ["music", "weather", "system", lastKind]),
    [withImage, lastKind],
  );
  const data = useWidgetData({ kinds, clocks: NO_EXTRAS, translateTo: null, gallery: false, shown: true, weather });

  if (withImage) {
    return (
      <div className="dash-grid" data-animated={image.picture?.animated || undefined}>
        <CenterImage image={image} scale={imageScale} />
        <WidgetCard column={1} row={1} kind="clock" size="medium" data={data} />
        <WidgetCard column={1} row={3} kind="calendar" size="large" data={data} />
        <WidgetCard column={11} row={1} kind="weather" size="medium" data={data} />
        <WidgetCard column={11} row={3} kind="music" size="medium" data={data} />
        <AppsCard column={11} row={5} apps={overview.frequent} named={false} />
      </div>
    );
  }
  return (
    <div className="dash-grid">
      <WidgetCard column={1} row={1} kind="clock" size="medium" data={data} />
      <WidgetCard column={1} row={3} kind="calendar" size="large" data={data} />
      <AppsCard column={5} row={1} apps={overview.frequent} named />
      <WidgetCard column={5} row={5} kind="music" size="medium" data={data} />
      <WidgetCard column={9} row={1} kind="weather" size="medium" data={data} />
      <WidgetCard column={9} row={3} kind="system" size="medium" data={data} />
      <div className="dash-focus" style={placed({ column: 9, row: 5 }, [2, 2])}>
        <FocusCard focusMinutes={focusMinutes} />
      </div>
      <WidgetCard column={11} row={5} kind={lastKind} size="small" design="ring" data={data} />
    </div>
  );
}
