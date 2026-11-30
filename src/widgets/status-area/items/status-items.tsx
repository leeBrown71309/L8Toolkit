import type { ReactNode } from "react";

import { useI18n } from "../../../i18n/i18n-context";
import type { PowerStatus, StatusAreaSettings, StatusItem } from "../../../shared/types";
import { BatteryPanel, BatteryPill, BatterySummary, describeBattery, formatPercent } from "./battery-item";
import { ClockPanel, ClockPill, ClockSummary } from "./clock-item";

/** Everything the status area draws for one item. */
export interface StatusItemView {
  key: StatusItem;
  /** Accessible name of its button in the pill. */
  label: string;
  /** Icon (and short text) in the pill. */
  pill: ReactNode;
  /** One line in the tongue, on hover. */
  summary: ReactNode;
  /** Shown in the top bar while its panel is open. */
  title: string;
  panel: ReactNode;
}

interface ItemSources {
  settings: StatusAreaSettings;
  power: PowerStatus | null;
  now: Date;
}

/**
 * The items to draw, in the user's order. An item with nothing to show
 * (no battery on a desktop PC) is left out rather than drawn empty.
 */
export function useStatusItems({ settings, power, now }: ItemSources): StatusItemView[] {
  const { t, locale } = useI18n();
  const views: StatusItemView[] = [];
  for (const key of settings.items) {
    switch (key) {
      case "battery": {
        const battery = power?.battery;
        if (!power || !battery) break;
        views.push({
          key,
          label: `${t("status.battery.title")}, ${formatPercent(locale, battery.percent)}, ${describeBattery(t, power, battery)}`,
          pill: <BatteryPill power={power} battery={battery} showPercent={settings.batteryPercent} />,
          summary: <BatterySummary power={power} battery={battery} />,
          title: t("status.battery.title"),
          panel: <BatteryPanel power={power} battery={battery} />,
        });
        break;
      }
      case "clock":
        views.push({
          key,
          label: t("status.clock.title"),
          pill: <ClockPill now={now} showDate={settings.clockDate} />,
          summary: <ClockSummary now={now} />,
          title: t("status.clock.title"),
          panel: <ClockPanel now={now} />,
        });
        break;
      // Background apps, network and sound arrive with their own sources.
      case "tray":
      case "network":
      case "sound":
        break;
    }
  }
  return views;
}
