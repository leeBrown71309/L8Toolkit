import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import type { DesktopWidget } from "../../../shared/types";
import { colorLook } from "../layout/colors";
import { fontOf } from "../layout/fonts";
import { GAP, PITCH } from "../layout/grid";
import { cellsOf, designOf } from "../layout/widget-kinds";
import type { WidgetData } from "../use-readings";
import { BatteryView } from "./battery-view";
import { CalendarView } from "./calendar-view";
import { ClockView } from "./clock-view";
import { LyricsView } from "./lyrics-view";
import { MusicView } from "./music-view";
import { StorageView } from "./storage-view";
import { SystemView } from "./system-view";
import { WeatherView } from "./weather-view";

/** How long a view takes to leave (desktop-cards.css). */
const LEAVE_MS = 160;

interface WidgetViewProps {
  widget: DesktopWidget;
  data: WidgetData;
}

/** A font chosen by hand, for the titles; nothing when the design keeps its own. */
function fontStyle(widget: DesktopWidget): CSSProperties | undefined {
  const { font: own } = designOf(widget);
  if (!own || widget.font === "" || widget.font === own) return undefined;
  const font = fontOf(widget.font, own);
  return {
    "--widget-font": font.family,
    "--widget-weight": Math.min(700, font.weight),
    // A wide font is drawn smaller, to hold where the design's own does.
    "--widget-scale": Math.min(1, fontOf(own).digit / font.digit),
  } as CSSProperties;
}

/** What a card shows (groups draw themselves). */
export function WidgetView({ widget, data }: WidgetViewProps) {
  const { kind, size } = widget;
  const design = designOf(widget).id;
  switch (kind) {
    case "clock":
      return <ClockView widget={widget} data={data} />;
    case "calendar":
      return (
        <div className="desk-font" style={fontStyle(widget)}>
          <CalendarView size={size} design={design} now={data.now} />
        </div>
      );
    case "weather":
      return <WeatherView size={size} design={design} weather={data.weather} />;
    case "system":
      return <SystemView size={size} design={design} vitals={data.vitals} />;
    case "storage":
      return <StorageView size={size} design={design} drives={data.drives} />;
    case "battery":
      return <BatteryView size={size} design={design} power={data.power} />;
    case "music":
      return <MusicView size={size} design={design} media={data.media} />;
    case "lyrics":
      return <LyricsView widget={widget} data={data} />;
    case "group":
      return null;
  }
}

/**
 * Each design and each size is its own drawing, laid out at its final
 * dimensions while the card around it glides: the old one fades out, the new one in.
 */
export function SizedView({ widget, data }: WidgetViewProps) {
  const viewKey = `${designOf(widget).id}-${widget.size}`;
  const [columns, rows] = cellsOf(widget);
  const color = colorLook(widget);
  const style = { width: columns * PITCH - GAP, height: rows * PITCH - GAP, ...color?.style };
  const content = (
    <div className="desk-view" style={style} data-colored={color && (color.exact ? "exact" : "tone")}>
      <WidgetView widget={widget} data={data} />
    </div>
  );
  const previous = useRef<{ key: string; content: ReactNode }>({ key: viewKey, content });
  const [leaving, setLeaving] = useState<{ key: string; content: ReactNode } | null>(null);

  useEffect(() => {
    if (previous.current.key !== viewKey) setLeaving(previous.current);
    previous.current = { key: viewKey, content };
  });
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(null), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  return (
    <>
      {leaving && leaving.key !== viewKey && (
        <div key={`leaving-${leaving.key}`} className="desk-view-slot" data-state="leaving">
          {leaving.content}
        </div>
      )}
      <div key={viewKey} className="desk-view-slot" data-state="entering">
        {content}
      </div>
    </>
  );
}
