import { backend } from "../../../../shared/backend";
import type { SearchResult, StartAction } from "../../../../shared/types";

/** Logs a failed backend call; the panel itself stays usable. */
export function failed(action: string) {
  return (error: unknown) => console.error(`Cannot ${action}`, error);
}

/** Opens a result like the notch's search does, then puts the panel away. */
export function openResult(result: SearchResult): void {
  backend
    .executeResult(result, "open")
    .then(() => backend.dockPopoverClose(false))
    .catch(failed("open the result"));
}

/** A Start entry (a folder, settings, power): Rust closes the panel first. */
export function runAction(action: StartAction): void {
  backend.dockStartAction(action).catch(failed("run the Start action"));
}

export function closeLauncher(restoreFocus: boolean): void {
  backend.dockPopoverClose(restoreFocus).catch(failed("close Start"));
}

/** "lee brown" → "Lee Brown": Windows keeps the name as typed. */
export function properName(name: string | null): string | null {
  if (!name) return null;
  return name.replace(/(^|[\s-])(\p{L})/gu, (_, separator: string, letter: string) => separator + letter.toUpperCase());
}

export function initials(name: string | null): string {
  if (!name) return "";
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/** True when the user asked the system for less motion. */
export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
