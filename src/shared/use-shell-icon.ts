import { useEffect, useState } from "react";

import { backend } from "./backend";

/** Bounded so a long session of searching cannot grow memory forever. */
const MAX_CACHED_ICONS = 600;
/**
 * One worker reads icons in the backend: asking for a whole list at once
 * (the Start panel's every app) only queues them there until they time out.
 */
const MAX_REQUESTS_IN_FLIGHT = 4;
/** An icon the backend could not read in time is asked for again, then dropped. */
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 600;

const resolvedIcons = new Map<string, string | null>();
const pendingIcons = new Map<string, Promise<string | null>>();
const waitingRequests: Array<() => void> = [];
let requestsInFlight = 0;

function rememberIcon(target: string, icon: string | null): void {
  resolvedIcons.set(target, icon);
  if (resolvedIcons.size > MAX_CACHED_ICONS) {
    const oldest = resolvedIcons.keys().next().value;
    if (oldest !== undefined) resolvedIcons.delete(oldest);
  }
}

/** Runs `request` once fewer than MAX_REQUESTS_IN_FLIGHT are running. */
function throttled<T>(request: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      requestsInFlight += 1;
      request()
        .then(resolve, reject)
        .finally(() => {
          requestsInFlight -= 1;
          waitingRequests.shift()?.();
        });
    };
    if (requestsInFlight < MAX_REQUESTS_IN_FLIGHT) run();
    else waitingRequests.push(run);
  });
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

async function fetchIcon(target: string): Promise<string | null> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const icon = await throttled(() => backend.resolveIcon(target));
      // Only a real answer is remembered: "not read yet" must be asked again.
      rememberIcon(target, icon);
      return icon;
    } catch (error: unknown) {
      if (attempt >= MAX_ATTEMPTS) {
        console.warn(`No icon for ${target}`, error);
        return null;
      }
      await wait(RETRY_DELAY_MS * attempt);
    }
  }
}

function loadIcon(target: string): Promise<string | null> {
  const pending = pendingIcons.get(target);
  if (pending) return pending;
  const request = fetchIcon(target).finally(() => pendingIcons.delete(target));
  pendingIcons.set(target, request);
  return request;
}

/**
 * Real app/file icon as a data URL, or null while loading / unavailable.
 * `enabled: false` defers the request (an icon scrolled out of view).
 */
export function useShellIcon(target: string | null, enabled = true): string | null {
  const [icon, setIcon] = useState<string | null>(() => (target ? resolvedIcons.get(target) ?? null : null));

  useEffect(() => {
    if (!target) {
      setIcon(null);
      return;
    }
    const cached = resolvedIcons.get(target);
    if (cached !== undefined) {
      setIcon(cached);
      return;
    }
    setIcon(null);
    if (!enabled) return;
    let alive = true;
    loadIcon(target).then((loaded) => {
      if (alive) setIcon(loaded);
    });
    return () => {
      alive = false;
    };
  }, [target, enabled]);

  return icon;
}
