import { ArrowDown, ArrowUp } from "@phosphor-icons/react";
import type { ReactNode } from "react";

import { useI18n } from "../../../i18n/i18n-context";
import type { WidgetSize } from "../../../shared/types";
import { formatBytes, formatDuration, formatPercent, formatRate, shareOf } from "../formats";
import { trafficCeiling } from "../layout/plot";
import type { VitalsHistory } from "../use-readings";
import { Curve, Ring, Segments } from "./parts";

import "./system.css";

interface SystemViewProps {
  size: WidgetSize;
  design: string;
  vitals: VitalsHistory | null;
}

interface Gauge {
  key: "cpu" | "memory" | "gpu";
  label: string;
  level: number;
  history: readonly number[];
}

const NOTHING_YET: VitalsHistory = {
  latest: { cpu: 0, memory: null, gpu: 0, network: { down: 0, up: 0 }, uptimeMinutes: 0 },
  cpu: [],
  memory: [],
  gpu: [],
  down: [],
  up: [],
};

/** Before the first reading the widget is drawn empty: it fills a moment later. */
export function SystemView({ size, design, vitals }: SystemViewProps) {
  const { t } = useI18n();
  const history = vitals ?? NOTHING_YET;
  const { latest } = history;
  const gauges: Gauge[] = [
    { key: "cpu", label: t("desktop.system.cpu"), level: latest.cpu, history: history.cpu },
    {
      key: "memory",
      label: t("desktop.system.memory"),
      level: latest.memory ? shareOf(latest.memory.used, latest.memory.total) : 0,
      history: history.memory,
    },
    // Left out on a PC whose graphics card Windows does not count.
    ...(latest.gpu === null
      ? []
      : [{ key: "gpu" as const, label: t("desktop.system.gpu"), level: latest.gpu, history: history.gpu }]),
  ];
  if (design === "graph") return <Graphs size={size} gauges={gauges} history={history} />;
  if (design === "segments") return <Lamps size={size} gauges={gauges} />;
  return <Rings size={size} gauges={gauges} />;
}

function Rings({ size, gauges }: { size: WidgetSize; gauges: Gauge[] }) {
  const { locale } = useI18n();
  if (size === "small") {
    const [outer, inner] = gauges;
    return (
      <div className="desk-rings" data-size={size}>
        <Ring level={outer?.level ?? 0} thickness={8.5} className="desk-rings__outer">
          <Ring level={inner?.level ?? 0} thickness={11.5} className="desk-rings__inner" />
        </Ring>
        <div className="desk-rings__legend">
          {[outer, inner].map(
            (gauge) =>
              gauge && (
                <span key={gauge.key} data-key={gauge.key}>
                  {gauge.label} <b>{formatPercent(gauge.level, locale)}</b>
                </span>
              ),
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="desk-rings" data-size={size}>
      {gauges.map(({ key, label, level }) => (
        <div key={key} className="desk-rings__gauge">
          <Ring level={level} thickness={9}>
            <strong>{Math.round(level)}</strong>
          </Ring>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

function Lamps({ size, gauges }: { size: WidgetSize; gauges: Gauge[] }) {
  const { locale } = useI18n();
  const upright = size === "small";
  return (
    <div className="desk-lamps" data-size={size}>
      {gauges.map(({ key, label, level }) => (
        <div key={key} className="desk-lamps__gauge">
          {upright && <b>{Math.round(level)}</b>}
          {!upright && <span>{label}</span>}
          <Segments level={level} count={upright ? 10 : 24} upright={upright} />
          {upright ? <span>{label}</span> : <b>{formatPercent(level, locale)}</b>}
        </div>
      ))}
    </div>
  );
}

interface PanelProps {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  children: ReactNode;
}

function Panel({ label, value, note, children }: PanelProps) {
  return (
    <div className="desk-graph__panel">
      <div className="desk-graph__head">
        <span>{label}</span>
        <b>{value}</b>
        {note && <small>{note}</small>}
      </div>
      <div className="desk-graph__plot">{children}</div>
    </div>
  );
}

function Graphs({ size, gauges, history }: { size: WidgetSize; gauges: Gauge[]; history: VitalsHistory }) {
  const { t, locale } = useI18n();
  const { memory, network, uptimeMinutes } = history.latest;
  const shown = size === "large" ? gauges : gauges.slice(0, size === "small" ? 1 : 2);
  const ceiling = trafficCeiling(history.down, history.up);
  return (
    <div className="desk-graph" data-size={size}>
      {shown.map(({ key, label, level, history: values }) => (
        <Panel
          key={key}
          label={label}
          value={formatPercent(level, locale)}
          note={
            size === "large" && key === "memory" && memory
              ? `${formatBytes(memory.used, locale)} / ${formatBytes(memory.total, locale)}`
              : size === "large" && key === "cpu"
                ? t("desktop.system.uptime", { duration: formatDuration(uptimeMinutes, locale) })
                : undefined
          }
        >
          <Curve values={values} />
        </Panel>
      ))}
      {size === "large" && (
        <Panel
          label={t("desktop.system.network")}
          value={
            <>
              <ArrowDown size={15} weight="bold" aria-label={t("desktop.system.down")} />
              {formatRate(network.down, locale)}
            </>
          }
          note={
            <>
              <ArrowUp size={10} weight="bold" aria-label={t("desktop.system.up")} /> {formatRate(network.up, locale)}
            </>
          }
        >
          <Curve values={history.down} max={ceiling} />
          <Curve values={history.up} max={ceiling} tone="quiet" />
        </Panel>
      )}
    </div>
  );
}
