import { useCallback, useEffect, useRef, useState } from "react";

import { backend } from "../../shared/backend";
import type {
  DriveUsage,
  Forecast,
  NowPlaying,
  PowerStatus,
  Vitals,
  WeatherSettings,
  WidgetKind,
} from "../../shared/types";
import { useNowPlaying } from "../music/use-now-playing";
import { shareOf } from "./formats";
import { HISTORY_LENGTH } from "./layout/plot";
import { useMinute } from "./use-desktop-state";
import { useLyrics, useTranslation, type LyricsReading } from "./use-lyrics";

const VITALS_EVERY_MS = 2000;
const DRIVES_EVERY_MS = 60_000;
const POWER_EVERY_MS = 15_000;
/** Rust keeps a forecast for 15 minutes: asking more often costs nothing. */
const WEATHER_EVERY_MS = 5 * 60_000;

/** The latest reading, and the ones before it for the curves (oldest first). */
export interface VitalsHistory {
  latest: Vitals;
  cpu: readonly number[];
  memory: readonly number[];
  gpu: readonly number[];
  down: readonly number[];
  up: readonly number[];
}

export type WeatherReading =
  | { state: "loading" | "noPlace" | "failed"; forecast: null }
  | { state: "ready"; forecast: Forecast };

/** Everything the widgets show that is not in their layout. */
export interface WidgetData {
  now: Date;
  media: NowPlaying | null;
  vitals: VitalsHistory | null;
  drives: readonly DriveUsage[] | null;
  power: PowerStatus | null;
  weather: WeatherReading;
  lyrics: LyricsReading;
  /** One per lyric line, when a widget asks for it. */
  translation: readonly string[] | null;
}

/**
 * Asks again and again while `active`: each wait starts once the answer is
 * in. Nothing is asked for a widget nobody has, or while they are hidden.
 */
function usePolling<T>(
  name: string,
  read: () => Promise<T>,
  everyMs: number,
  active: boolean,
  onValue: (value: T) => void,
  onFailure?: () => void,
): void {
  useEffect(() => {
    if (!active) return;
    let timer = 0;
    let alive = true;
    const ask = () => {
      read()
        .then((value) => {
          if (alive) onValue(value);
        })
        .catch((error: unknown) => {
          console.error(`Cannot read the ${name}`, error);
          if (alive) onFailure?.();
        })
        .finally(() => {
          if (alive) timer = window.setTimeout(ask, everyMs);
        });
    };
    ask();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [active, read, everyMs]);
}

const pushed = (values: readonly number[] | undefined, value: number) =>
  [...(values ?? []), value].slice(-HISTORY_LENGTH);

function useVitals(active: boolean): VitalsHistory | null {
  const [history, setHistory] = useState<VitalsHistory | null>(null);
  usePolling("PC's load", backend.desktopVitals, VITALS_EVERY_MS, active, (latest) =>
    setHistory((before) => ({
      latest,
      cpu: pushed(before?.cpu, latest.cpu),
      memory: pushed(before?.memory, latest.memory ? shareOf(latest.memory.used, latest.memory.total) : 0),
      gpu: pushed(before?.gpu, latest.gpu ?? 0),
      down: pushed(before?.down, latest.network.down),
      up: pushed(before?.up, latest.network.up),
    })),
  );
  return history;
}

const LOADING: WeatherReading = { state: "loading", forecast: null };

function useWeather(active: boolean, settings: WeatherSettings | undefined): WeatherReading {
  const [reading, setReading] = useState<WeatherReading>(LOADING);
  const key = JSON.stringify(settings);
  const asked = useRef("");
  // Another city: its own answer, never the former one's.
  const read = useCallback(() => {
    if (asked.current !== key) setReading(LOADING);
    asked.current = key;
    return backend.weatherForecast();
  }, [key]);
  usePolling(
    "weather",
    read,
    WEATHER_EVERY_MS,
    active && settings !== undefined,
    (forecast) => setReading(forecast ? { state: "ready", forecast } : { state: "noPlace", forecast: null }),
    () => setReading((before) => (before.state === "ready" ? before : { state: "failed", forecast: null })),
  );
  return reading;
}

interface Needs {
  kinds: ReadonlySet<WidgetKind>;
  /** What the clocks show besides the time. */
  clocks: { weather: boolean; gauges: boolean };
  /** The language of the lyrics' translation; null when no widget shows one. */
  translateTo: string | null;
  /** The gallery shows a sample of everything. */
  gallery: boolean;
  shown: boolean;
  weather: WeatherSettings | undefined;
}

export function useWidgetData({ kinds, clocks, translateTo, gallery, shown, weather }: Needs): WidgetData {
  const needs = (kind: WidgetKind) => shown && (gallery || kinds.has(kind));
  const gauges = shown && (clocks.gauges || gallery);
  const now = useMinute();
  const media = useNowPlaying(gallery || kinds.has("music") || kinds.has("lyrics"));
  // Not for the gallery: a title only leaves the PC once a lyrics widget is there.
  const lyrics = useLyrics(media, shown && kinds.has("lyrics"));
  const translation = useTranslation(lyrics, translateTo !== null, translateTo ?? "");
  const vitals = useVitals(needs("system") || gauges);
  const [drives, setDrives] = useState<readonly DriveUsage[] | null>(null);
  usePolling("drives", backend.desktopDrives, DRIVES_EVERY_MS, needs("storage") || gauges, setDrives);
  const [power, setPower] = useState<PowerStatus | null>(null);
  usePolling("battery", backend.desktopPower, POWER_EVERY_MS, needs("battery"), setPower);
  const reading = useWeather(needs("weather") || (shown && clocks.weather), weather);
  return { now, media, vitals, drives, power, weather: reading, lyrics, translation };
}
