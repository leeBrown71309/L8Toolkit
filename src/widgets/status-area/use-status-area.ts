import { createContext, useContext, useEffect, useState } from "react";

import { backend, BACKEND_EVENTS } from "../../shared/backend";
import type { AppAudio, PowerStatus, SoundSnapshot } from "../../shared/types";
import { useBackendEvent } from "../../shared/use-backend-event";

export interface StatusSources {
  power: PowerStatus | null;
  /** null until the first read. */
  sound: SoundSnapshot | null;
}

/** The system's state, read once and then kept current by Rust's events. */
export function useStatusSources(): StatusSources {
  const [power, setPower] = useState<PowerStatus | null>(null);
  const [sound, setSound] = useState<SoundSnapshot | null>(null);

  useEffect(() => {
    let alive = true;
    backend
      .statusAreaState()
      .then((snapshot) => {
        if (!alive) return;
        setPower(snapshot.power);
        setSound(snapshot.sound);
      })
      .catch((error: unknown) => console.error("Cannot read the status area", error));
    return () => {
      alive = false;
    };
  }, []);

  useBackendEvent<PowerStatus | null>(BACKEND_EVENTS.statusPower, setPower);
  useBackendEvent<SoundSnapshot>(BACKEND_EVENTS.statusSound, setSound);
  return { power, sound };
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
