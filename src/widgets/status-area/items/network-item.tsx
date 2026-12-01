import {
  Check,
  GlobeX,
  LockSimple,
  Network,
  NetworkX,
  WifiHigh,
  WifiLow,
  WifiMedium,
  WifiNone,
  WifiSlash,
  WifiX,
  type Icon,
} from "@phosphor-icons/react";

import { useState } from "react";

import { useI18n, type Translate } from "../../../i18n/i18n-context";
import { backend } from "../../../shared/backend";
import type { NetworkSnapshot, WifiAdapter, WifiNetwork } from "../../../shared/types";
import { PanelLink, SegmentedChoice, StatusSwitch } from "../status-controls";
import { runAction, usePanelOpen, useWifiScan } from "../use-status-area";

/** Windows' own thresholds for its signal bars, roughly. */
const STRONG_SIGNAL = 66;
const FAIR_SIGNAL = 33;

export function wifiIcon(signal: number | null): Icon {
  if (signal === null || signal >= STRONG_SIGNAL) return WifiHigh;
  if (signal >= FAIR_SIGNAL) return WifiMedium;
  return signal > 0 ? WifiLow : WifiNone;
}

export function networkIcon(network: NetworkSnapshot): Icon {
  switch (network.kind) {
    case "wifi":
      return network.internet ? wifiIcon(network.signal) : WifiX;
    case "wired":
      return network.internet ? Network : NetworkX;
    case "offline":
      return network.wifiAdapter && !network.wifiOn ? WifiSlash : GlobeX;
  }
}

function signalWord(t: Translate, signal: number): string {
  if (signal >= STRONG_SIGNAL) return t("status.network.signal.strong");
  if (signal >= FAIR_SIGNAL) return t("status.network.signal.fair");
  return t("status.network.signal.weak");
}

/** The connection's name: the Wi-Fi network, "Ethernet", or nothing. */
export function connectionName(t: Translate, network: NetworkSnapshot): string {
  switch (network.kind) {
    case "wifi":
      return network.ssid ?? t("status.network.wifi");
    case "wired":
      return t("status.network.wired");
    case "offline":
      return network.wifiAdapter && !network.wifiOn ? t("status.network.wifiOff") : t("status.network.offline");
  }
}

/** "Connected", "No internet", "Strong signal"... */
export function connectionState(t: Translate, network: NetworkSnapshot): string {
  if (network.kind === "offline") return t("status.network.notConnected");
  if (!network.internet) return t("status.network.noInternet");
  if (network.kind === "wifi" && network.signal !== null) return signalWord(t, network.signal);
  return t("status.network.connected");
}

export function NetworkPill({ network }: { network: NetworkSnapshot }) {
  const Glyph = networkIcon(network);
  return <Glyph size={16} weight="bold" aria-hidden="true" />;
}

export function NetworkSummary({ network }: { network: NetworkSnapshot }) {
  const { t } = useI18n();
  return (
    <span className="status-summary__line">
      <strong className="status-summary__ellipsis">{connectionName(t, network)}</strong>
      {network.kind !== "offline" && (
        <>
          <span className="status-summary__dot" aria-hidden="true" />
          <span>{connectionState(t, network)}</span>
        </>
      )}
    </span>
  );
}

function NetworkRow({ entry, adapter }: { entry: WifiNetwork; adapter: string | null }) {
  const { t } = useI18n();
  const Glyph = wifiIcon(entry.signal);
  const join = () => {
    if (entry.connected) return;
    // Windows has its password: join here. Otherwise its own picker asks for it.
    if (entry.known) runAction(backend.statusAreaConnectWifi(adapter, entry.ssid), "join the network");
    else runAction(backend.statusAreaOpenSystemPage("wifiNetworks"), "open Windows' Wi-Fi list");
  };
  return (
    <button type="button" className="wifi-row" aria-current={entry.connected || undefined} onClick={join}>
      <Glyph size={16} weight="bold" className="wifi-row__signal" aria-hidden="true" />
      <span className="wifi-row__name">{entry.ssid}</span>
      {entry.known && !entry.connected && <span className="wifi-row__tag">{t("status.network.saved")}</span>}
      {entry.secured && <LockSimple size={12} className="wifi-row__lock" aria-label={t("status.network.secured")} />}
      {entry.connected && <Check size={13} weight="bold" className="wifi-row__check" aria-hidden="true" />}
    </button>
  );
}

/**
 * The connection as one adapter sees it: its own Wi-Fi network, or (when it
 * is not connected) the PC's connection, so a cable still shows.
 */
function adapterView(network: NetworkSnapshot, adapter: WifiAdapter | null): NetworkSnapshot {
  if (!adapter) return network;
  if (adapter.connected) {
    return { ...network, kind: "wifi", ssid: adapter.ssid, signal: adapter.signal, wifiOn: adapter.radioOn };
  }
  const wired = network.kind === "wired";
  return { ...network, kind: wired ? "wired" : "offline", ssid: null, signal: null, wifiOn: adapter.radioOn };
}

export function NetworkPanel({ network }: { network: NetworkSnapshot }) {
  const { t } = useI18n();
  const open = usePanelOpen();
  // Several adapters (a card and a USB key): the panel shows one at a time.
  const [chosen, setChosen] = useState<string | null>(null);
  const adapter =
    network.adapters.find((candidate) => candidate.id === chosen) ??
    network.adapters.find((candidate) => candidate.connected) ??
    network.adapters[0] ??
    null;
  const shown = adapterView(network, adapter);
  const listing = open && adapter !== null && adapter.radioOn;
  const scan = useWifiScan(listing, adapter?.id ?? null);
  const Glyph = networkIcon(shown);
  const blocked = network.locationBlocked || Boolean(scan?.locationBlocked);
  // The connected network is shown above: the list holds the others.
  const others = scan?.networks.filter((entry) => !entry.connected) ?? [];

  return (
    <div className="status-panel__body">
      {network.adapters.length > 1 && adapter && (
        <div className="adapter-choice">
          <SegmentedChoice
            label={t("status.network.adapter")}
            options={network.adapters.map((candidate) => ({ value: candidate.id, label: candidate.name }))}
            value={adapter.id}
            onChange={setChosen}
          />
          <span className="adapter-choice__hardware">{adapter.description}</span>
        </div>
      )}

      {adapter && (
        <div className="status-switch-row">
          <span className="status-switch-row__label">{network.adapters.length > 1 ? adapter.name : t("status.network.wifi")}</span>
          <StatusSwitch
            label={adapter.name}
            checked={adapter.radioOn}
            onChange={(on) => runAction(backend.statusAreaSetWifi(adapter.id, on), on ? "turn Wi-Fi on" : "turn Wi-Fi off")}
          />
        </div>
      )}

      <div className="connection-card" data-kind={shown.kind} data-internet={shown.internet}>
        <span className="connection-card__icon">
          <Glyph size={20} weight="bold" />
        </span>
        <span className="connection-card__text">
          <span className="connection-card__name">{connectionName(t, shown)}</span>
          <span className="connection-card__state">{connectionState(t, shown)}</span>
        </span>
        {shown.kind === "wifi" && (
          <button
            type="button"
            className="status-pill-button"
            onClick={() => runAction(backend.statusAreaDisconnectWifi(adapter?.id ?? null), "leave the network")}
          >
            {t("status.network.disconnect")}
          </button>
        )}
      </div>

      {blocked && (
        <div className="status-note status-note--action">
          <span>{t("status.network.locationBlocked")}</span>
          <button
            type="button"
            className="status-pill-button"
            onClick={() => runAction(backend.statusAreaOpenSystemPage("location"), "open the location settings")}
          >
            {t("status.network.allowLocation")}
          </button>
        </div>
      )}

      {listing && !blocked && (
        <section className="status-section">
          <h3 className="status-section__title">{t("status.network.available")}</h3>
          {scan === null ? (
            <p className="status-muted">{t("status.network.searching")}</p>
          ) : others.length === 0 ? (
            <p className="status-muted">{t("status.network.none")}</p>
          ) : (
            <div className="wifi-list">
              {others.map((entry) => (
                <NetworkRow key={entry.ssid} entry={entry} adapter={adapter?.id ?? null} />
              ))}
            </div>
          )}
          <button
            type="button"
            className="status-text-button"
            onClick={() => runAction(backend.statusAreaOpenSystemPage("wifiNetworks"), "open Windows' Wi-Fi list")}
          >
            {t("status.network.other")}
          </button>
        </section>
      )}

      <PanelLink page="network" label={t("status.network.settings")} />
    </div>
  );
}
