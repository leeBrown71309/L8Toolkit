import { CloudSlash, MapPin } from "@phosphor-icons/react";
import { useMemo } from "react";

import { useI18n } from "../../../i18n/i18n-context";
import { backend } from "../../../shared/backend";
import { timeFormat } from "../../../shared/clock-format";
import type { DayWeather, Forecast, HourWeather, Sky, WidgetSize } from "../../../shared/types";
import { formatDegrees } from "../formats";
import type { WeatherReading } from "../use-readings";
import { SkyDots, SkyIcon } from "./parts";

import "./weather.css";

interface WeatherViewProps {
  size: WidgetSize;
  design: string;
  weather: WeatherReading;
}

export function WeatherView({ size, design, weather }: WeatherViewProps) {
  if (weather.state !== "ready") return <NoWeather size={size} state={weather.state} />;
  const { forecast } = weather;
  switch (design) {
    case "sky":
      return <SkyCard size={size} forecast={forecast} />;
    case "days":
      return size === "large" ? <DayRows forecast={forecast} /> : <DayColumns forecast={forecast} />;
    case "dots":
      return <Dotted size={size} forecast={forecast} />;
    default:
      return <Conditions size={size} forecast={forecast} />;
  }
}

function openSettings(): void {
  backend.desktopOpenSettings().catch((error: unknown) => console.error("Cannot open the settings", error));
}

function NoWeather({ size, state }: { size: WidgetSize; state: "loading" | "noPlace" | "failed" }) {
  const { t } = useI18n();
  if (state === "loading") return <div className="desk-weather-empty" aria-busy="true" />;
  const Icon = state === "noPlace" ? MapPin : CloudSlash;
  return (
    <div className="desk-weather-empty" data-size={size}>
      <Icon size={22} weight="fill" />
      <b>{t(state === "noPlace" ? "desktop.weather.noPlace" : "desktop.weather.failed")}</b>
      {state === "noPlace" ? (
        <button type="button" className="desk-weather-empty__button" onClick={openSettings}>
          {t("desktop.weather.choose")}
        </button>
      ) : (
        <span>{t("desktop.weather.failed.hint")}</span>
      )}
    </div>
  );
}

function useSkyName() {
  const { t } = useI18n();
  return (sky: Sky, daylight: boolean) =>
    t(sky === "clear" && !daylight ? "desktop.sky.clearNight" : `desktop.sky.${sky}`);
}

/** Hours and days as they are in the place, not on this PC. */
function usePlaceFormats(timeZone: string) {
  const { locale } = useI18n();
  return useMemo(() => {
    const { hour12 } = timeFormat(locale).resolvedOptions();
    const hour = new Intl.DateTimeFormat(locale, { hour: "numeric", hour12, timeZone });
    const weekday = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone });
    const longWeekday = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone });
    return {
      hour: ({ atMs }: HourWeather) => hour.format(atMs),
      weekday: ({ atMs }: DayWeather) => weekday.format(atMs).replace(".", ""),
      longWeekday: ({ atMs }: DayWeather) => longWeekday.format(atMs),
    };
  }, [locale, timeZone]);
}

function HighLow({ day }: { day: DayWeather | undefined }) {
  if (!day) return null;
  return (
    <span className="desk-weather__range">
      {formatDegrees(day.high)} <i>{formatDegrees(day.low)}</i>
    </span>
  );
}

/** The next hours, without the one under way. */
function Hours({ forecast, count }: { forecast: Forecast; count: number }) {
  const formats = usePlaceFormats(forecast.timeZone);
  return (
    <div className="desk-weather__hours">
      {forecast.hours.slice(1, count + 1).map((hour) => (
        <div key={hour.atMs}>
          <small>{formats.hour(hour)}</small>
          <SkyIcon sky={hour.sky} daylight={hour.daylight} size={24} />
          <span>{formatDegrees(hour.temperature)}</span>
        </div>
      ))}
    </div>
  );
}

function Conditions({ size, forecast }: { size: WidgetSize; forecast: Forecast }) {
  const { t } = useI18n();
  const skyName = useSkyName();
  const { now, place, days } = forecast;
  const name = skyName(now.sky, now.daylight);
  if (size === "small") {
    return (
      <div className="desk-weather" data-size={size}>
        <div className="desk-weather__top">
          <b className="desk-weather__place">{place}</b>
          <SkyIcon sky={now.sky} daylight={now.daylight} size={34} />
        </div>
        <strong className="desk-weather__degrees">{formatDegrees(now.temperature)}</strong>
        <div className="desk-weather__foot">
          <span>{name}</span>
          <HighLow day={days[0]} />
        </div>
      </div>
    );
  }
  return (
    <div className="desk-weather" data-size={size}>
      <div className="desk-weather__main">
        <strong className="desk-weather__degrees">{formatDegrees(now.temperature)}</strong>
        <div className="desk-weather__what">
          <b>{place}</b>
          <span>{name}</span>
        </div>
        <SkyIcon sky={now.sky} daylight={now.daylight} size={52} />
      </div>
      {size === "large" && (
        <div className="desk-weather__facts">
          <span>
            {t("desktop.weather.feelsLike")} <b>{formatDegrees(now.feelsLike)}</b>
          </span>
          <span>
            {t("desktop.weather.humidity")} <b>{Math.round(now.humidity)} %</b>
          </span>
          <span>
            {t("desktop.weather.wind")} <b>{Math.round(now.wind)} km/h</b>
          </span>
        </div>
      )}
      <Hours forecast={forecast} count={6} />
      {size === "large" && <Ranges forecast={forecast} count={3} />}
    </div>
  );
}

/** The card is the sky itself: its color, its sun, its clouds. */
function SkyCard({ size, forecast }: { size: WidgetSize; forecast: Forecast }) {
  const skyName = useSkyName();
  const { now, place, days } = forecast;
  return (
    <div className="desk-sky" data-size={size} data-sky={now.sky} data-night={!now.daylight || undefined}>
      <Scene sky={now.sky} daylight={now.daylight} />
      <div className="desk-sky__text">
        <b>{place}</b>
        <strong>{formatDegrees(now.temperature)}</strong>
        <span className="desk-sky__foot">
          <span>{skyName(now.sky, now.daylight)}</span>
          <HighLow day={days[0]} />
        </span>
      </div>
    </div>
  );
}

const STARS = [
  [28, 16, 1.1],
  [52, 34, 0.8],
  [86, 12, 0.9],
  [104, 46, 1.2],
  [70, 58, 0.7],
  [134, 22, 0.8],
  [16, 50, 0.8],
  [150, 60, 1],
] as const;
const FALL = [18, 38, 58, 78, 98, 118, 138];

/** Drawn in the right part of the card; the text has the left one. */
function Scene({ sky, daylight }: { sky: Sky; daylight: boolean }) {
  const sunny = sky === "clear" || sky === "partlyCloudy";
  const cloudy = sky !== "clear" && sky !== "fog";
  return (
    <svg className="desk-sky__scene" viewBox="0 0 160 148" aria-hidden="true">
      {!daylight && sunny && (
        <g fill="#fff">
          {STARS.map(([x, y, r]) => (
            <circle key={`${x} ${y}`} cx={x} cy={y} r={r} opacity="0.8" />
          ))}
        </g>
      )}
      {sunny && (
        <>
          <circle cx="116" cy="46" r="52" className="desk-sky__halo" />
          <circle cx="116" cy="46" r="37" className="desk-sky__halo" />
          <circle cx="116" cy="46" r="24" className="desk-sky__star" />
          {!daylight && (
            <g fill="#b9c0dc" opacity="0.6">
              <circle cx="108" cy="40" r="4" />
              <circle cx="122" cy="52" r="5.500" />
              <circle cx="121" cy="35" r="2.600" />
            </g>
          )}
        </>
      )}
      {cloudy && (
        <>
          <path className="desk-sky__cloud" data-far d="M86 58a17 17 0 0 1 2-34 25 25 0 0 1 47-3 19 19 0 0 1 4 37Z" />
          <path className="desk-sky__cloud" d="M52 100a21 21 0 0 1 1-42 31 31 0 0 1 59-5 24 24 0 0 1 2 47Z" />
        </>
      )}
      {(sky === "rain" || sky === "drizzle" || sky === "storm") && (
        <g className="desk-sky__rain">
          {FALL.filter((_, index) => sky !== "drizzle" || index % 2 === 0).map((x, index) => (
            <path key={x} d={`M${x + 8} ${index % 2 === 0 ? 112 : 120}l-5 14`} />
          ))}
        </g>
      )}
      {sky === "storm" && <path d="M90 92 72 116h12l-5 20 24-28H90l7-16Z" fill="#ffd25e" />}
      {sky === "snow" && (
        <g fill="#fff">
          {FALL.map((x, index) => (
            <circle key={x} cx={x + 4} cy={index % 2 === 0 ? 116 : 130} r={index % 3 === 0 ? 3.4 : 2.4} />
          ))}
        </g>
      )}
      {sky === "fog" && (
        <g className="desk-sky__fog">
          <path d="M60 34h96M36 58h116M70 82h90M44 106h100" />
        </g>
      )}
    </svg>
  );
}

function DayColumns({ forecast }: { forecast: Forecast }) {
  const { t } = useI18n();
  const formats = usePlaceFormats(forecast.timeZone);
  return (
    <div className="desk-days">
      {forecast.days.slice(0, 5).map((day, index) => (
        <div key={day.atMs} className="desk-days__day" data-today={index === 0 || undefined}>
          <b>{index === 0 ? t("desktop.weather.today") : formats.weekday(day)}</b>
          <SkyIcon sky={day.sky} daylight size={32} />
          <strong>{formatDegrees(day.high)}</strong>
          <span>{formatDegrees(day.low)}</span>
        </div>
      ))}
    </div>
  );
}

function DayRows({ forecast }: { forecast: Forecast }) {
  const skyName = useSkyName();
  const { now, place } = forecast;
  return (
    <div className="desk-day-rows">
      <div className="desk-day-rows__head">
        <b>{place}</b>
        <span>
          {formatDegrees(now.temperature)} · {skyName(now.sky, now.daylight)}
        </span>
      </div>
      <Ranges forecast={forecast} count={7} />
    </div>
  );
}

/** Each day's low and high on one common scale: warm and cold days show at a glance. */
function Ranges({ forecast, count }: { forecast: Forecast; count: number }) {
  const { t } = useI18n();
  const formats = usePlaceFormats(forecast.timeZone);
  const days = forecast.days.slice(0, count);
  const coldest = Math.min(...days.map(({ low }) => low));
  const span = Math.max(1, Math.max(...days.map(({ high }) => high)) - coldest);
  const at = (degrees: number) => ((degrees - coldest) / span) * 100;
  return (
    <div className="desk-ranges">
      {days.map((day, index) => (
        <div key={day.atMs} className="desk-ranges__row">
          <b>{index === 0 ? t("desktop.weather.today") : formats.longWeekday(day)}</b>
          <SkyIcon sky={day.sky} daylight size={22} />
          <span>{formatDegrees(day.low)}</span>
          <i>
            <i style={{ left: `${at(day.low)}%`, right: `${100 - at(day.high)}%` }} />
          </i>
          <strong>{formatDegrees(day.high)}</strong>
        </div>
      ))}
    </div>
  );
}

function Dotted({ size, forecast }: { size: WidgetSize; forecast: Forecast }) {
  const skyName = useSkyName();
  const { now, place, days } = forecast;
  return (
    <div className="desk-dotted" data-size={size}>
      <div className="desk-dotted__text">
        <strong>{formatDegrees(now.temperature)}</strong>
        <span>
          <b>{size === "small" ? skyName(now.sky, now.daylight) : place}</b>
          {size !== "small" && <small>{skyName(now.sky, now.daylight)}</small>}
        </span>
        {size !== "small" && <HighLow day={days[0]} />}
      </div>
      <SkyDots sky={now.sky} daylight={now.daylight} />
    </div>
  );
}
