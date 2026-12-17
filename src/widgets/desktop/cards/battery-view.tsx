import { Lightning, PlugsConnected } from "@phosphor-icons/react";
import type { CSSProperties } from "react";

import { useI18n } from "../../../i18n/i18n-context";
import type { PowerStatus, WidgetSize } from "../../../shared/types";
import { formatDuration, formatPercent } from "../formats";
import { Ring } from "./parts";

import "./battery.css";

interface BatteryViewProps {
  size: WidgetSize;
  design: string;
  power: PowerStatus | null;
}

/** From there Windows itself warns. */
const LOW_PERCENT = 20;
const CELLS = [0, 1, 2, 3, 4];

export function BatteryView({ size, design, power }: BatteryViewProps) {
  const { t, locale } = useI18n();
  if (!power) return <div className="desk-battery" aria-busy="true" />;
  const { battery, onMains } = power;
  if (!battery) {
    return (
      <div className="desk-battery" data-size="small">
        <PlugsConnected size={24} weight="fill" className="desk-battery__plug" />
        <span className="desk-battery__state">{t("desktop.battery.none")}</span>
      </div>
    );
  }
  const { percent, secondsLeft } = battery;
  const low = percent <= LOW_PERCENT && !onMains;
  const state = onMains
    ? t(percent >= 100 || !battery.charging ? "desktop.battery.plugged" : "desktop.battery.charging")
    : secondsLeft !== null
      ? t("desktop.battery.left", { duration: formatDuration(secondsLeft / 60, locale) })
      : t("desktop.battery.onBattery");
  const value = formatPercent(percent, locale);
  const bolt = onMains && <Lightning size={14} weight="fill" className="desk-battery__bolt" />;

  if (design === "ring") {
    return (
      <div className="desk-battery desk-battery--ring">
        <Ring level={percent} thickness={9.5} alert={low}>
          {bolt}
          <strong>{value}</strong>
        </Ring>
        <span className="desk-battery__state">{state}</span>
      </div>
    );
  }
  if (design === "level") {
    return (
      <div
        className="desk-battery desk-battery--level"
        data-alert={low || undefined}
        style={{ "--filled": `${percent}%` } as CSSProperties}
      >
        <i />
        <strong>{value}</strong>
        <span className="desk-battery__state">
          {bolt} {state}
        </span>
      </div>
    );
  }
  return (
    <div className="desk-battery" data-size={size} data-alert={low || undefined}>
      <div className="desk-battery__head">
        <strong>{value}</strong>
        {bolt}
      </div>
      <div className="desk-battery__shell" aria-hidden="true">
        {CELLS.map((cell) => {
          const filled = Math.min(100, Math.max(0, percent * CELLS.length - cell * 100));
          return <i key={cell} style={{ "--filled": `${filled}%` } as CSSProperties} />;
        })}
      </div>
      <span className="desk-battery__state">{state}</span>
    </div>
  );
}
