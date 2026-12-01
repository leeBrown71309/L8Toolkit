import type { ReactNode } from "react";

import { useI18n } from "../../../i18n/i18n-context";
import type { NetworkSnapshot, PowerStatus, SoundSnapshot, StatusAreaSettings, StatusItem } from "../../../shared/types";
import { connectionName, connectionState, NetworkPanel, NetworkPill, NetworkSummary } from "./network-item";
import { BatteryPanel, BatteryPill, BatterySummary, describeBattery, formatPercent } from "./battery-item";
import { ClockPanel, ClockPill, ClockSummary } from "./clock-item";
import { describeOutput, SoundPanel, SoundPill, SoundSummary } from "./sound-item";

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
  sound: SoundSnapshot | null;
  network: NetworkSnapshot | null;
  now: Date;
}

/**
 * The items to draw, in the user's order. An item with nothing to show
 * (no battery on a desktop PC) is left out rather than drawn empty.
 */
export function useStatusItems({ settings, power, sound, network, now }: ItemSources): StatusItemView[] {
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
      case "sound":
        if (!sound) break;
        views.push({
          key,
          label: `${t("status.sound.title")}, ${describeOutput(t, locale, sound)}`,
          pill: <SoundPill sound={sound} />,
          summary: <SoundSummary sound={sound} />,
          title: t("status.sound.title"),
          panel: <SoundPanel sound={sound} />,
        });
        break;
      case "network":
        if (!network) break;
        views.push({
          key,
          label: `${t("status.network.title")}, ${connectionName(t, network)}, ${connectionState(t, network)}`,
          pill: <NetworkPill network={network} />,
          summary: <NetworkSummary network={network} />,
          title: t("status.network.title"),
          panel: <NetworkPanel network={network} />,
        });
        break;
      // Background apps arrive with their own source.
      case "tray":
        break;
    }
  }
  return views;
}
