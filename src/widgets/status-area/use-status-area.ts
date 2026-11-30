import { useEffect, useState } from "react";

import { backend, BACKEND_EVENTS } from "../../shared/backend";
import type { PowerStatus } from "../../shared/types";
import { useBackendEvent } from "../../shared/use-backend-event";

/** The power state, read once and then kept current by Rust's events. */
export function usePowerStatus(): PowerStatus | null {
  const [power, setPower] = useState<PowerStatus | null>(null);

  useEffect(() => {
    let alive = true;
    backend
      .statusAreaState()
      .then((snapshot) => {
        if (alive) setPower(snapshot.power);
      })
      .catch((error: unknown) => console.error("Cannot read the status area", error));
    return () => {
      alive = false;
    };
  }, []);

  useBackendEvent<PowerStatus | null>(BACKEND_EVENTS.statusPower, setPower);
  return power;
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
