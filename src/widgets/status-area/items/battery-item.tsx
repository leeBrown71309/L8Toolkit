import { Lightning } from "@phosphor-icons/react";

import { useI18n, type Translate } from "../../../i18n/i18n-context";
import { backend } from "../../../shared/backend";
import type { BatteryDetails, PowerMode, PowerStatus } from "../../../shared/types";
import { PanelLink, SegmentedChoice } from "../status-controls";
import { runAction } from "../use-status-area";

/** At or below this charge the battery turns red (Windows warns at 20 %). */
const LOW_PERCENT = 20;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

type BatteryTone = "charging" | "low" | "saver" | "normal";

function batteryTone(power: PowerStatus, battery: BatteryDetails): BatteryTone {
  if (battery.charging || (power.onMains && battery.percent >= 100)) return "charging";
  if (battery.percent <= LOW_PERCENT) return "low";
  if (power.saverOn) return "saver";
  return "normal";
}

export function formatPercent(locale: string, percent: number): string {
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(percent / 100);
}

/** "3 h 25 min" / "3 h 25", or "40 min" under an hour. */
export function formatDuration(t: Translate, seconds: number): string {
  const totalMinutes = Math.max(1, Math.round(seconds / SECONDS_PER_MINUTE));
  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  const minutes = totalMinutes % MINUTES_PER_HOUR;
  if (hours === 0) return t("status.duration.minutes", { minutes });
  return t("status.duration.hoursMinutes", { hours, minutes: String(minutes).padStart(2, "0") });
}

/** "On battery · 3 h 25 left", "Charging", "Fully charged"... */
export function describeBattery(t: Translate, power: PowerStatus, battery: BatteryDetails): string {
  if (battery.charging) return t("status.battery.charging");
  if (power.onMains) return battery.percent >= 100 ? t("status.battery.full") : t("status.battery.pluggedIn");
  if (battery.secondsLeft !== null) {
    return t("status.battery.timeLeft", { time: formatDuration(t, battery.secondsLeft) });
  }
  return t("status.battery.onBattery");
}

/**
 * A battery drawn at its real level: the fill is a scaled bar (transform),
 * so a level change glides instead of jumping.
 */
export function BatteryGlyph({ power, battery, size = "small" }: { power: PowerStatus; battery: BatteryDetails; size?: "small" | "large" }) {
  const tone = batteryTone(power, battery);
  return (
    <span className="battery-glyph" data-size={size} data-tone={tone} aria-hidden="true">
      <span className="battery-glyph__body">
        <span className="battery-glyph__fill" style={{ transform: `scaleX(${Math.max(0.04, battery.percent / 100)})` }} />
        {tone === "charging" && <Lightning className="battery-glyph__bolt" weight="fill" />}
      </span>
      <span className="battery-glyph__nub" />
    </span>
  );
}

export function BatteryPill({ power, battery, showPercent }: { power: PowerStatus; battery: BatteryDetails; showPercent: boolean }) {
  const { locale } = useI18n();
  return (
    <>
      <BatteryGlyph power={power} battery={battery} />
      {showPercent && <span className="status-item__text">{formatPercent(locale, battery.percent)}</span>}
    </>
  );
}

export function BatterySummary({ power, battery }: { power: PowerStatus; battery: BatteryDetails }) {
  const { t, locale } = useI18n();
  return (
    <span className="status-summary__line">
      <strong>{formatPercent(locale, battery.percent)}</strong>
      <span className="status-summary__dot" aria-hidden="true" />
      <span>{power.saverOn && !power.onMains ? t("status.battery.saver") : describeBattery(t, power, battery)}</span>
    </span>
  );
}

export function BatteryPanel({ power, battery }: { power: PowerStatus; battery: BatteryDetails }) {
  const { t, locale } = useI18n();
  const modes: { value: PowerMode; label: string }[] = [
    { value: "efficiency", label: t("status.power.efficiency") },
    { value: "balanced", label: t("status.power.balanced") },
    { value: "performance", label: t("status.power.performance") },
  ];
  const tone = batteryTone(power, battery);

  return (
    <div className="status-panel__body">
      <div className="battery-hero">
        <BatteryGlyph power={power} battery={battery} size="large" />
        <div className="battery-hero__text">
          <span className="battery-hero__value">{formatPercent(locale, battery.percent)}</span>
          <span className="battery-hero__caption">{describeBattery(t, power, battery)}</span>
        </div>
      </div>
      <div className="status-meter" data-tone={tone} role="presentation">
        <span className="status-meter__fill" style={{ transform: `scaleX(${battery.percent / 100})` }} />
      </div>
      {power.saverOn && <p className="status-note">{t("status.battery.saver")}</p>}
      {power.mode && (
        <section className="status-section">
          <h3 className="status-section__title">{t("status.power.mode")}</h3>
          <SegmentedChoice
            label={t("status.power.mode")}
            options={modes}
            value={power.mode}
            onChange={(mode) => runAction(backend.statusAreaSetPowerMode(mode), "change the power mode")}
          />
        </section>
      )}
      <PanelLink page="power" label={t("status.power.settings")} />
    </div>
  );
}
