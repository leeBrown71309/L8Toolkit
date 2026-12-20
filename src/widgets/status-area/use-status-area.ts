import { createContext, useContext, useEffect, useState } from "react";

import { backend, BACKEND_EVENTS } from "../../shared/backend";
import type {
  AppAudio,
  BluetoothSnapshot,
  NetworkSnapshot,
  PowerStatus,
  QuickSettings,
  SoundSnapshot,
  TrayIconView,
  WifiScan,
} from "../../shared/types";
import { useBackendEvent } from "../../shared/use-backend-event";

export interface StatusSources {
  power: PowerStatus | null;
  /** null until the first read. */
  sound: SoundSnapshot | null;
  network: NetworkSnapshot | null;
  tray: TrayIconView[];
  bluetooth: BluetoothSnapshot | null;
  /** The optional quick settings; null until the first read. */
  quick: QuickSettings | null;
}

/** The system's state, read once and then kept current by Rust's events. */
export function useStatusSources(): StatusSources {
  const [power, setPower] = useState<PowerStatus | null>(null);
  const [sound, setSound] = useState<SoundSnapshot | null>(null);
  const [network, setNetwork] = useState<NetworkSnapshot | null>(null);
  const [tray, setTray] = useState<TrayIconView[]>([]);
  const [bluetooth, setBluetooth] = useState<BluetoothSnapshot | null>(null);
  const [quick, setQuick] = useState<QuickSettings | null>(null);

  useEffect(() => {
    let alive = true;
    backend
      .statusAreaState()
      .then((snapshot) => {
        if (!alive) return;
        setPower(snapshot.power);
        setSound(snapshot.sound);
        setNetwork(snapshot.network);
        setTray(snapshot.tray);
        setBluetooth(snapshot.bluetooth);
        setQuick(snapshot.quick);
      })
      .catch((error: unknown) => console.error("Cannot read the status area", error));
    return () => {
      alive = false;
    };
  }, []);

  useBackendEvent<PowerStatus | null>(BACKEND_EVENTS.statusPower, setPower);
  useBackendEvent<SoundSnapshot>(BACKEND_EVENTS.statusSound, setSound);
  useBackendEvent<NetworkSnapshot>(BACKEND_EVENTS.statusNetwork, setNetwork);
  useBackendEvent<TrayIconView[]>(BACKEND_EVENTS.statusTray, setTray);
  useBackendEvent<BluetoothSnapshot>(BACKEND_EVENTS.statusBluetooth, setBluetooth);
  useBackendEvent<QuickSettings>(BACKEND_EVENTS.statusQuick, setQuick);
  return { power, sound, network, tray, bluetooth, quick };
}

/**
 * The Wi-Fi networks in range, followed only while `watched` (the network
 * panel is open): opening asks the adapter for a fresh scan.
 */
export function useWifiScan(watched: boolean, adapter: string | null): WifiScan | null {
  const [scan, setScan] = useState<WifiScan | null>(null);

  useEffect(() => {
    if (!watched) return;
    let alive = true;
    // Another adapter: its own networks, not the previous one's.
    setScan(null);
    backend
      .statusAreaWatchNetworks(true, adapter)
      .then((current) => {
        if (alive) setScan(current);
      })
      .catch((error: unknown) => console.error("Cannot list the Wi-Fi networks", error));
    return () => {
      alive = false;
      runAction(backend.statusAreaWatchNetworks(false, null), "stop following the Wi-Fi networks");
    };
  }, [watched, adapter]);

  useBackendEvent<WifiScan>(BACKEND_EVENTS.statusNetworks, (next) => {
    if (watched) setScan(next);
  });
  return scan;
}

/** True inside the panel while it is open (it stays mounted to fade out). */
export const PanelOpenContext = createContext(false);

export function usePanelOpen(): boolean {
  return useContext(PanelOpenContext);
}

/**
 * The mixer's apps, followed only while `watched` (the sound panel is open):
 * Rust reads them twice a second then, never otherwise.
 */
export function useMixer(watched: boolean): AppAudio[] {
  const [apps, setApps] = useState<AppAudio[]>([]);

  useEffect(() => {
    if (!watched) return;
    let alive = true;
    backend
      .statusAreaWatchMixer(true)
      .then((current) => {
        if (alive) setApps(current);
      })
      .catch((error: unknown) => console.error("Cannot read the mixer", error));
    return () => {
      alive = false;
      runAction(backend.statusAreaWatchMixer(false), "stop following the mixer");
    };
  }, [watched]);

  useBackendEvent<AppAudio[]>(BACKEND_EVENTS.statusApps, (next) => {
    if (watched) setApps(next);
  });
  return apps;
}

const MINUTE_MS = 60_000;

/**
 * The current time, updated right on each minute change (one timer a
 * minute, not a ticking interval), and again when the PC wakes up.
 */
export function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer: number | undefined;
    const schedule = () => {
      const current = new Date();
      setNow(current);
      const untilNextMinute = MINUTE_MS - (current.getTime() % MINUTE_MS) + 20;
      timer = window.setTimeout(schedule, untilNextMinute);
    };
    schedule();
    // A sleeping PC freezes timers: catch up as soon as the page is seen again.
    const resync = () => {
      window.clearTimeout(timer);
      schedule();
    };
    document.addEventListener("visibilitychange", resync);
    window.addEventListener("focus", resync);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resync);
      window.removeEventListener("focus", resync);
    };
  }, []);

  return now;
}

/** Runs a backend call from a click, logging (never swallowing) a failure. */
export function runAction(action: Promise<unknown>, description: string): void {
  action.catch((error: unknown) => console.error(`Cannot ${description}`, error));
}
