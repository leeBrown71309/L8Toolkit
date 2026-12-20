import type { ReactNode } from "react";

import { useI18n } from "../../../i18n/i18n-context";
import { BluetoothPanel, BluetoothPill, BluetoothSummary, describeBluetooth } from "./bluetooth-item";
import type {
  BluetoothSnapshot,
  NetworkSnapshot,
  PowerStatus,
  QuickSettings,
  SoundSnapshot,
  StatusAreaSettings,
  StatusItem,
  TrayIconView,
} from "../../../shared/types";
import { TrayPanel, TrayPill, TraySummary } from "./tray-item";
import { connectionName, connectionState, NetworkPanel, NetworkPill, NetworkSummary } from "./network-item";
import { BatteryPanel, BatteryPill, BatterySummary, describeBattery, formatPercent } from "./battery-item";
import { ClockPanel, ClockPill, ClockSummary } from "./clock-item";
import { describeOutput, SoundPanel, SoundPill, SoundSummary } from "./sound-item";
import {
  describeSwitch,
  describeVpn,
  KeyboardPanel,
  KeyboardPill,
  KeyboardSummary,
  ProjectPanel,
  ProjectPill,
  ProjectSummary,
  switchState,
  SwitchPanel,
  SwitchPill,
  SwitchSummary,
  switchTitle,
  VpnPanel,
  VpnPill,
  VpnSummary,
  type SwitchItem,
} from "./quick-items";

/** The optional items that are a plain on/off switch of Windows. */
const SWITCH_ITEMS: readonly StatusItem[] = ["nightLight", "airplane", "doNotDisturb", "hotspot"];

function isSwitchItem(item: StatusItem): item is SwitchItem {
  return SWITCH_ITEMS.includes(item);
}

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
  tray: TrayIconView[];
  bluetooth: BluetoothSnapshot | null;
  quick: QuickSettings | null;
  now: Date;
  /** Folds the open panel (after a click that hands over to another app). */
  closePanel: () => void;
}

/**
 * The items to draw, in the user's order. An item with nothing to show
 * (no battery on a desktop PC) is left out rather than drawn empty.
 */
export function useStatusItems({
  settings,
  power,
  sound,
  network,
  tray,
  bluetooth,
  quick,
  now,
  closePanel,
}: ItemSources): StatusItemView[] {
  const { t, locale } = useI18n();
  const views: StatusItemView[] = [];
  for (const key of settings.items) {
    if (isSwitchItem(key)) {
      // Nothing to show before the first read, or on a PC without this switch.
      const on = quick ? switchState(key, quick) : null;
      if (on === null) continue;
      views.push({
        key,
        label: `${switchTitle(t, key)}, ${describeSwitch(t, on)}`,
        pill: <SwitchPill item={key} on={on} />,
        summary: <SwitchSummary item={key} on={on} />,
        title: switchTitle(t, key),
        panel: quick && <SwitchPanel item={key} quick={quick} on={on} />,
      });
      continue;
    }
    switch (key) {
      case "keyboard":
        if (!quick) break;
        views.push({
          key,
          label: `${t("status.keyboard.title")}, ${quick.keyboard.name || quick.keyboard.code}`,
          pill: <KeyboardPill keyboard={quick.keyboard} />,
          summary: <KeyboardSummary keyboard={quick.keyboard} />,
          title: t("status.keyboard.title"),
          panel: <KeyboardPanel keyboard={quick.keyboard} />,
        });
        break;
      case "project":
        views.push({
          key,
          label: t("status.project.title"),
          pill: <ProjectPill />,
          summary: <ProjectSummary />,
          title: t("status.project.title"),
          panel: <ProjectPanel onDone={closePanel} />,
        });
        break;
      case "vpn":
        if (!quick) break;
        views.push({
          key,
          label: `${t("status.vpn.title")}, ${describeVpn(t, quick)}`,
          pill: <VpnPill quick={quick} />,
          summary: <VpnSummary quick={quick} />,
          title: t("status.vpn.title"),
          panel: <VpnPanel quick={quick} />,
        });
        break;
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
          summary: <SoundSummary sound={sound} showPercent={settings.volumePercent} />,
          title: t("status.sound.title"),
          panel: <SoundPanel sound={sound} />,
        });
        break;
      case "bluetooth":
        // A PC without Bluetooth has nothing to show here.
        if (!bluetooth?.available) break;
        views.push({
          key,
          label: `${t("status.bluetooth.title")}, ${describeBluetooth(t, bluetooth)}`,
          pill: <BluetoothPill bluetooth={bluetooth} />,
          summary: <BluetoothSummary bluetooth={bluetooth} />,
          title: t("status.bluetooth.title"),
          panel: <BluetoothPanel bluetooth={bluetooth} />,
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
      case "tray":
        if (tray.length === 0) break;
        views.push({
          key,
          label: `${t("status.tray.title")}, ${t("status.tray.count", { count: tray.length })}`,
          pill: <TrayPill icons={tray} />,
          summary: <TraySummary icons={tray} />,
          title: t("status.tray.title"),
          panel: <TrayPanel icons={tray} onDone={closePanel} />,
        });
        break;
    }
  }
  return views;
}
