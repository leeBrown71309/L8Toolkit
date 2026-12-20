import {
  Airplane,
  AppWindow,
  ArrowDown,
  ArrowUp,
  BatteryHigh,
  Bell,
  Bluetooth,
  Broadcast,
  Clock,
  Keyboard,
  Monitor,
  Moon,
  Shield,
  SpeakerHigh,
  WifiHigh,
} from "@phosphor-icons/react";
import type { ComponentType } from "react";

import { useI18n } from "../../i18n/i18n-context";
import type { MessageKey } from "../../i18n/messages/en";
import type { SettingsSnapshot, StatusAreaSettings, StatusItem } from "../../shared/types";
import { SectionHeader, Segmented, SettingRow, SettingsGroup, Toggle } from "../components/controls";
import type { SettingsController } from "../use-settings-controller";

interface StatusAreaSectionProps {
  snapshot: SettingsSnapshot;
  controller: SettingsController;
}

/**
 * Every item, in the order offered. The last seven are optional: they are not
 * on the pill until the user switches them on (Rust's `StatusItem::DEFAULT`).
 */
const ALL_ITEMS: StatusItem[] = [
  "tray",
  "bluetooth",
  "network",
  "sound",
  "battery",
  "clock",
  "nightLight",
  "airplane",
  "doNotDisturb",
  "keyboard",
  "project",
  "hotspot",
  "vpn",
];

const ITEM_TEXTS: Record<StatusItem, { label: MessageKey; description: MessageKey }> = {
  tray: { label: "statusSettings.item.tray", description: "statusSettings.item.tray.description" },
  bluetooth: { label: "statusSettings.item.bluetooth", description: "statusSettings.item.bluetooth.description" },
  network: { label: "statusSettings.item.network", description: "statusSettings.item.network.description" },
  sound: { label: "statusSettings.item.sound", description: "statusSettings.item.sound.description" },
  battery: { label: "statusSettings.item.battery", description: "statusSettings.item.battery.description" },
  clock: { label: "statusSettings.item.clock", description: "statusSettings.item.clock.description" },
  nightLight: { label: "statusSettings.item.nightLight", description: "statusSettings.item.nightLight.description" },
  airplane: { label: "statusSettings.item.airplane", description: "statusSettings.item.airplane.description" },
  doNotDisturb: { label: "statusSettings.item.doNotDisturb", description: "statusSettings.item.doNotDisturb.description" },
  keyboard: { label: "statusSettings.item.keyboard", description: "statusSettings.item.keyboard.description" },
  project: { label: "statusSettings.item.project", description: "statusSettings.item.project.description" },
  hotspot: { label: "statusSettings.item.hotspot", description: "statusSettings.item.hotspot.description" },
  vpn: { label: "statusSettings.item.vpn", description: "statusSettings.item.vpn.description" },
};

const ITEM_ICONS: Record<StatusItem, ComponentType<{ size?: number }>> = {
  tray: AppWindow,
  bluetooth: Bluetooth,
  network: WifiHigh,
  sound: SpeakerHigh,
  battery: BatteryHigh,
  clock: Clock,
  nightLight: Moon,
  airplane: Airplane,
  doNotDisturb: Bell,
  keyboard: Keyboard,
  project: Monitor,
  hotspot: Broadcast,
  vpn: Shield,
};

/** The shown items in their order, then the hidden ones. */
export function orderedItems(shown: StatusItem[]): { item: StatusItem; shown: boolean }[] {
  const hidden = ALL_ITEMS.filter((item) => !shown.includes(item));
  return [...shown.map((item) => ({ item, shown: true })), ...hidden.map((item) => ({ item, shown: false }))];
}

/** Moves a shown item one place left (-1) or right (1). */
export function moveItem(items: StatusItem[], item: StatusItem, step: -1 | 1): StatusItem[] {
  const index = items.indexOf(item);
  const target = index + step;
  if (index < 0 || target < 0 || target >= items.length) return items;
  const next = [...items];
  [next[index], next[target]] = [next[target] as StatusItem, item];
  return next;
}

/** The pill in the top-right corner: whether it shows, and what it holds. */
export function StatusAreaSection({ snapshot, controller }: StatusAreaSectionProps) {
  const { t } = useI18n();
  const status = snapshot.settings.statusArea;
  const update = (patch: Partial<StatusAreaSettings>) =>
    controller.updateSettings((settings) => ({ ...settings, statusArea: { ...settings.statusArea, ...patch } }));

  const setShown = (item: StatusItem, shown: boolean) =>
    update({ items: shown ? [...status.items, item] : status.items.filter((current) => current !== item) });

  return (
    <>
      <SectionHeader title={t("statusSettings.title")} description={t("statusSettings.description")} />

      <SettingsGroup title={t("statusSettings.group")}>
        <SettingRow
          label={t("statusSettings.enable")}
          description={t("statusSettings.enable.description")}
          control={<Toggle label={t("statusSettings.enable")} checked={status.enabled} onChange={(enabled) => update({ enabled })} />}
        />
        <SettingRow
          label={t("statusSettings.idle")}
          description={
            status.idleDisplay === "hidden"
              ? t("statusSettings.idle.hidden.description")
              : t("statusSettings.idle.visible.description")
          }
          disabled={!status.enabled}
          control={
            <Segmented
              label={t("statusSettings.idle")}
              value={status.idleDisplay}
              options={[
                { value: "visible", label: t("notchSettings.idle.visible") },
                { value: "hidden", label: t("notchSettings.idle.hidden") },
              ]}
              onChange={(idleDisplay) => update({ idleDisplay })}
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title={t("statusSettings.items")}>
        <SettingRow label={t("statusSettings.items.label")} description={t("statusSettings.items.description")} disabled={!status.enabled}>
          <ul className="folder-list">
            {orderedItems(status.items).map(({ item, shown }) => {
              const Icon = ITEM_ICONS[item];
              const name = t(ITEM_TEXTS[item].label);
              const position = status.items.indexOf(item);
              return (
                <li key={item} className="folder-list__item status-item-row" data-hidden={!shown || undefined}>
                  <span className="pinned-app__identity">
                    <Icon size={18} />
                    <span className="pinned-app__name">{name}</span>
                    <span className="status-item-row__description">{t(ITEM_TEXTS[item].description)}</span>
                  </span>
                  <span className="pinned-app__actions">
                    <button
                      type="button"
                      className="icon-button"
                      disabled={!shown || position === 0}
                      aria-label={t("statusSettings.items.left", { name })}
                      onClick={() => update({ items: moveItem(status.items, item, -1) })}
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      disabled={!shown || position === status.items.length - 1}
                      aria-label={t("statusSettings.items.right", { name })}
                      onClick={() => update({ items: moveItem(status.items, item, 1) })}
                    >
                      <ArrowDown size={14} />
                    </button>
                    <Toggle label={t("statusSettings.items.show", { name })} checked={shown} onChange={(next) => setShown(item, next)} />
                  </span>
                </li>
              );
            })}
          </ul>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("statusSettings.details")}>
        <SettingRow
          label={t("statusSettings.batteryPercent")}
          description={t("statusSettings.batteryPercent.description")}
          control={
            <Toggle
              label={t("statusSettings.batteryPercent")}
              checked={status.batteryPercent}
              onChange={(batteryPercent) => update({ batteryPercent })}
            />
          }
        />
        <SettingRow
          label={t("statusSettings.volumePercent")}
          description={t("statusSettings.volumePercent.description")}
          control={
            <Toggle
              label={t("statusSettings.volumePercent")}
              checked={status.volumePercent}
              onChange={(volumePercent) => update({ volumePercent })}
            />
          }
        />
        <SettingRow
          label={t("statusSettings.clockDate")}
          description={t("statusSettings.clockDate.description")}
          control={<Toggle label={t("statusSettings.clockDate")} checked={status.clockDate} onChange={(clockDate) => update({ clockDate })} />}
        />
      </SettingsGroup>
    </>
  );
}
