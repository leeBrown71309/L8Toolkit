import {
  Bluetooth,
  BluetoothConnected,
  BluetoothSlash,
  DeviceMobile,
  GameController,
  Headphones,
  Keyboard,
  Mouse,
  Watch,
  type Icon,
} from "@phosphor-icons/react";

import { useI18n, type Translate } from "../../../i18n/i18n-context";
import { backend } from "../../../shared/backend";
import type { BluetoothDevice, BluetoothSnapshot } from "../../../shared/types";
import { PanelLink, StatusSwitch } from "../status-controls";
import { runAction } from "../use-status-area";

/** Words in device names that tell what they are (Windows gives no kind for paired endpoints). */
const DEVICE_KINDS: { pattern: RegExp; icon: Icon }[] = [
  { pattern: /bud|pod|head|ear|casque|écouteur|ecouteur|wh-|wf-|speaker|enceinte|sound|audio/i, icon: Headphones },
  { pattern: /mouse|souris|mx /i, icon: Mouse },
  { pattern: /keyboard|clavier|keys/i, icon: Keyboard },
  { pattern: /controller|manette|gamepad|xbox|dualsense|dualshock/i, icon: GameController },
  { pattern: /watch|montre|band/i, icon: Watch },
  { pattern: /phone|galaxy|pixel|redmi|xiaomi|oneplus|tél/i, icon: DeviceMobile },
];

export function deviceIcon(name: string): Icon {
  return DEVICE_KINDS.find(({ pattern }) => pattern.test(name))?.icon ?? Bluetooth;
}

export function bluetoothIcon(bluetooth: BluetoothSnapshot): Icon {
  if (!bluetooth.on) return BluetoothSlash;
  return bluetooth.devices.some((device) => device.connected) ? BluetoothConnected : Bluetooth;
}

/** "Off", "On", "Wireless Earbuds" or "2 devices connected". */
export function describeBluetooth(t: Translate, bluetooth: BluetoothSnapshot): string {
  if (!bluetooth.on) return t("status.bluetooth.off");
  const connected = bluetooth.devices.filter((device) => device.connected);
  if (connected.length === 1) return connected[0]?.name ?? t("status.bluetooth.on");
  if (connected.length > 1) return t("status.bluetooth.connectedCount", { count: connected.length });
  return t("status.bluetooth.on");
}

export function BluetoothPill({ bluetooth }: { bluetooth: BluetoothSnapshot }) {
  const Glyph = bluetoothIcon(bluetooth);
  return <Glyph size={16} weight="bold" aria-hidden="true" />;
}

export function BluetoothSummary({ bluetooth }: { bluetooth: BluetoothSnapshot }) {
  const { t } = useI18n();
  return (
    <span className="status-summary__line">
      <strong>{t("status.bluetooth.title")}</strong>
      <span className="status-summary__dot" aria-hidden="true" />
      <span className="status-summary__ellipsis">{describeBluetooth(t, bluetooth)}</span>
    </span>
  );
}

function DeviceRow({ device }: { device: BluetoothDevice }) {
  const { t } = useI18n();
  const Glyph = deviceIcon(device.name);
  return (
    <button
      type="button"
      className="bluetooth-row"
      data-connected={device.connected || undefined}
      // Windows has no public way to connect a paired device: its settings do it.
      onClick={() => runAction(backend.statusAreaOpenSystemPage("bluetooth"), "open the Bluetooth settings")}
    >
      <span className="bluetooth-row__icon">
        <Glyph size={16} weight={device.connected ? "fill" : "regular"} />
      </span>
      <span className="bluetooth-row__text">
        <span className="bluetooth-row__name">{device.name}</span>
        <span className="bluetooth-row__state">
          {device.connected ? t("status.bluetooth.connected") : t("status.bluetooth.paired")}
        </span>
      </span>
    </button>
  );
}

export function BluetoothPanel({ bluetooth }: { bluetooth: BluetoothSnapshot }) {
  const { t } = useI18n();
  return (
    <div className="status-panel__body">
      <div className="status-switch-row">
        <span className="status-switch-row__label">{t("status.bluetooth.switch")}</span>
        <StatusSwitch
          label={t("status.bluetooth.switch")}
          checked={bluetooth.on}
          onChange={(on) => runAction(backend.statusAreaSetBluetooth(on), on ? "turn Bluetooth on" : "turn Bluetooth off")}
        />
      </div>

      {bluetooth.on && (
        <section className="status-section">
          <h3 className="status-section__title">{t("status.bluetooth.devices")}</h3>
          {bluetooth.devices.length === 0 ? (
            <p className="status-muted">{t("status.bluetooth.none")}</p>
          ) : (
            <div className="bluetooth-list">
              {bluetooth.devices.map((device) => (
                <DeviceRow key={device.id} device={device} />
              ))}
            </div>
          )}
          <button
            type="button"
            className="status-text-button"
            onClick={() => runAction(backend.statusAreaOpenSystemPage("bluetooth"), "open the Bluetooth settings")}
          >
            {t("status.bluetooth.add")}
          </button>
        </section>
      )}

      <PanelLink page="bluetooth" label={t("status.bluetooth.settings")} />
    </div>
  );
}
