import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { useI18n } from "../../../i18n/i18n-context";
import { REGION, timeFormat } from "../../../shared/clock-format";
import type { DesktopWidget, WidgetPart, WidgetSize } from "../../../shared/types";
import { firstDayOfWeek, isSameDay, monthGrid } from "../../status-area/items/calendar";
import { formatDegrees, shareOf } from "../formats";
import { fitTime, fontOf, type WidgetFont } from "../layout/fonts";
import { GAP, PITCH } from "../layout/grid";
import { cellsOf, designOf, showsPart } from "../layout/widget-kinds";
import type { WidgetData } from "../use-readings";
import { Ring, SkyIcon } from "./parts";

import "./clock.css";

interface ClockViewProps {
  widget: DesktopWidget;
  data: WidgetData;
}

interface FaceProps {
  size: WidgetSize;
  now: Date;
  data: WidgetData;
  font: WidgetFont;
  shows: (part: WidgetPart) => boolean;
  /** The card's own size, in pixels. */
  width: number;
  height: number;
}

export function ClockView({ widget, data }: ClockViewProps) {
  const design = designOf(widget);
  const [columns, rows] = cellsOf(widget);
  const face: FaceProps = {
    size: widget.size,
    now: data.now,
    data,
    font: fontOf(widget.font, design.font),
    shows: (part) => showsPart(widget, part),
    width: columns * PITCH - GAP,
    height: rows * PITCH - GAP,
  };
  switch (design.id) {
    case "poster":
      return <Poster {...face} />;
    case "duo":
      return <Duo {...face} />;
    case "dial":
      return <DialFace {...face} />;
    case "flip":
      return <Flip {...face} />;
    case "stack":
      return <Stack {...face} />;
    case "ring":
      return <SecondsRing {...face} />;
    default:
      return <Digits {...face} />;
  }
}

/** The time in pieces, in the region's clock style. */
function useTime(now: Date) {
  const { locale } = useI18n();
  const format = useMemo(() => timeFormat(locale), [locale]);
  const parts = format.formatToParts(now);
  const part = (wanted: string) => parts.find(({ type }) => type === wanted)?.value;
  return { hours: part("hour") ?? "", minutes: part("minute") ?? "", period: part("dayPeriod") };
}

function useDate(now: Date, options: Intl.DateTimeFormatOptions): string {
  const { locale } = useI18n();
  const key = JSON.stringify(options);
  return useMemo(() => new Intl.DateTimeFormat(locale, options), [locale, key]).format(now);
}

const twoDigits = (value: number) => String(value).padStart(2, "0");

/** Calls `draw` at once, then as each second starts, until the widget goes away. */
function useEachSecond(draw: (now: Date) => void): void {
  const latest = useRef(draw);
  latest.current = draw;
  useEffect(() => {
    let timer = 0;
    const tick = () => {
      const now = new Date();
      latest.current(now);
      timer = window.setTimeout(tick, 1000 - now.getMilliseconds());
    };
    tick();
    return () => window.clearTimeout(timer);
  }, []);
}

/** Two digits in fixed places: the time beside them must not tremble every second. */
function Seconds({ font }: { font: WidgetFont }) {
  const tens = useRef<HTMLSpanElement>(null);
  const units = useRef<HTMLSpanElement>(null);
  // Written straight to the page: nothing for React to draw every second.
  useEachSecond((at) => {
    const [ten = "", unit = ""] = twoDigits(at.getSeconds());
    if (tens.current) tens.current.textContent = ten;
    if (units.current) units.current.textContent = unit;
  });
  const place = { width: `${font.digit + font.tracking}em` };
  return (
    <span className="desk-time__seconds" aria-hidden="true">
      <span ref={tens} style={place} />
      <span ref={units} style={place} />
    </span>
  );
}

function Colon({ font }: { font: WidgetFont }) {
  const style = { margin: `0 ${-font.colonTrim}em`, transform: `translateY(${-font.colonLift}em)` };
  return (
    <span className="desk-time__colon" style={style}>
      :
    </span>
  );
}

interface TimeTextProps {
  now: Date;
  font: WidgetFont;
  /** The room there is; the digits take all of it, up to `limit` pixels. */
  box: { width: number; height: number };
  limit?: number;
  seconds?: boolean;
  padded?: boolean;
  /** AM or PM, when there is no room for it here: the face writes it elsewhere. */
  withoutPeriod?: boolean;
}

/** "09:41", as large as its place and its font allow. Its box is cut to the height of the digits. */
function TimeText({ now, font, box, limit, seconds = false, padded = false, withoutPeriod = false }: TimeTextProps) {
  const { hours, minutes, period } = useTime(now);
  const marked = period !== undefined && !withoutPeriod;
  // Always as for two digits of hours: the size must not change at ten o'clock.
  const shape = { digits: seconds ? 6 : 4, colons: seconds ? 2 : 1, period: marked };
  const fontSize = Math.min(fitTime(font, shape, box), limit ?? Number.POSITIVE_INFINITY);
  const style = {
    fontFamily: font.family,
    fontSize,
    fontWeight: font.weight,
    letterSpacing: `${font.tracking}em`,
  };
  return (
    <time className="desk-time" dateTime={now.toISOString()} style={style}>
      {padded && !period ? hours.padStart(2, "0") : hours}
      <Colon font={font} />
      {minutes}
      {seconds && (
        <>
          <Colon font={font} />
          <Seconds font={font} />
        </>
      )}
      {marked && <span className="desk-time__period">{period}</span>}
    </time>
  );
}

/** The sky and the degrees, in the line of the date. */
function WeatherNote({ data }: { data: WidgetData }) {
  const { forecast } = data.weather;
  if (!forecast) return null;
  return (
    <span className="desk-clock__weather">
      <SkyIcon sky={forecast.now.sky} daylight={forecast.now.daylight} size={18} />
      {formatDegrees(forecast.now.temperature)}
    </span>
  );
}

/** Card paddings and line heights, as in clock.css. */
const DIGITS_PAD = { small: 15, medium: 18 };
const DIGITS_FOOT = 34;

function Digits({ size, now, data, font, shows, width, height }: FaceProps) {
  const small = size === "small";
  // The small card has no room for the whole name of the day.
  const date = useDate(now, { weekday: small ? "short" : "long", day: "numeric", month: "long" });
  const weather = shows("weather") && data.weather.forecast !== null;
  const foot = shows("date") || weather;
  const pad = small ? DIGITS_PAD.small : DIGITS_PAD.medium;
  const box = { width: width - 2 * pad, height: height - 2 * pad - (foot ? DIGITS_FOOT : 0) };
  return (
    <div className="desk-clock" data-size={size} data-alone={!foot || undefined}>
      <TimeText now={now} font={font} box={box} seconds={shows("seconds")} />
      {foot && (
        <div className="desk-clock__foot">
          {shows("date") && <span className="desk-clock__date">{date}</span>}
          {weather && <WeatherNote data={data} />}
        </div>
      )}
    </div>
  );
}

/** Height of what stands under the poster's time, with the space above it. */
const POSTER_FOOT = { medium: 0, large: 56, huge: 74 };

/** A poster on the wallpaper: the time in stencil capitals, the rest very small under it. */
function Poster({ size, now, data, font, shows, width, height }: FaceProps) {
  const { t } = useI18n();
  const { weather, vitals, drives } = data;
  const date = useDate(now, { day: "2-digit", month: "long", year: "numeric" });
  const { forecast } = weather;
  const today = forecast?.days[0];
  const memory = vitals?.latest.memory;
  const system = drives?.find((drive) => drive.system);
  const gauges = [
    { key: "cpu", label: t("desktop.system.cpu"), level: vitals?.latest.cpu ?? 0 },
    { key: "memory", label: t("desktop.system.memory"), level: memory ? shareOf(memory.used, memory.total) : 0 },
    {
      key: "disk",
      label: system?.letter ?? t("desktop.system.disk"),
      level: system ? shareOf(system.total - system.free, system.total) : 0,
    },
  ];
  const withWeather = shows("weather") && forecast !== null;
  const foot = withWeather || shows("gauges");
  const dateSize = Math.round(height * 0.115);
  const footRoom = foot ? POSTER_FOOT[size === "huge" ? "huge" : size === "large" ? "large" : "medium"] : 0;
  const box = {
    width: width - 16,
    height: height - 20 - (shows("date") ? dateSize * 1.7 : 0) - footRoom,
  };
  return (
    <div className="desk-poster" data-size={size}>
      <div className="desk-poster__sheet">
        {shows("date") && (
          <div className="desk-poster__date" style={{ fontFamily: font.family, fontSize: dateSize }}>
            {date}
          </div>
        )}
        <TimeText now={now} font={font} box={box} seconds={shows("seconds")} padded />
        {foot && (
          <div className="desk-poster__foot" data-alone={!(withWeather && shows("gauges")) || undefined}>
            {withWeather && (
              <div className="desk-poster__weather">
                <SkyIcon sky={forecast.now.sky} daylight={forecast.now.daylight} size={size === "huge" ? 34 : 28} />
                <span>
                  <b>{formatDegrees(forecast.now.temperature)}</b>
                  {today && (
                    <small>
                      {formatDegrees(today.high)} / {formatDegrees(today.low)}
                    </small>
                  )}
                </span>
              </div>
            )}
            {shows("gauges") && (
              <div className="desk-poster__gauges">
                {gauges.map(({ key, label, level }) => (
                  <div key={key} className="desk-poster__gauge">
                    <Ring level={level} thickness={10}>
                      <span>{Math.round(level)}</span>
                    </Ring>
                    <small>{label}</small>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** The time and the month side by side. */
function Duo({ size, now, shows }: FaceProps) {
  const { locale } = useI18n();
  const month = useDate(now, { month: "long" });
  const weekdays = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: "narrow" }), [locale]);
  const weeks = monthGrid(now.getFullYear(), now.getMonth(), firstDayOfWeek(REGION));
  return (
    <div className="desk-duo" data-size={size}>
      <div className="desk-duo__dial">
        <Dial detailed={size !== "medium"} seconds={shows("seconds")} />
      </div>
      <div className="desk-duo__month">
        <b>{month}</b>
        <div className="desk-duo__days">
          {weeks[0]?.map(({ date }) => (
            <i key={date.getDay()}>{weekdays.format(date)}</i>
          ))}
          {weeks.flat().map(({ date, inMonth }) => (
            <span key={date.toDateString()} data-today={isSameDay(date, now) || undefined}>
              {inMonth ? date.getDate() : ""}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Space between two leaves, and how wide a leaf is for its height. */
const LEAF_GAP = 8;
const LEAF_RATIO = 1.16;

function Flip({ size, now, font, shows, width, height }: FaceProps) {
  const { hours, minutes, period } = useTime(now);
  const date = useDate(now, { weekday: "long", day: "numeric", month: "long" });
  const count = shows("seconds") ? 3 : 2;
  const room = { width: width - 30 - LEAF_GAP * (count - 1), height: height - 32 - (shows("date") ? 32 : 0) };
  // An even height: the two halves meet on a whole pixel.
  const leaf = 2 * Math.floor(Math.min(room.height, room.width / count / LEAF_RATIO) / 2);
  const digits = { width: leaf * LEAF_RATIO * 0.84, height: leaf * 0.7 };
  const style = {
    "--leaf": `${leaf}px`,
    fontFamily: font.family,
    fontSize: fitTime(font, { digits: 2, colons: 0 }, digits),
    fontWeight: font.weight,
    letterSpacing: `${font.tracking}em`,
  } as CSSProperties;
  return (
    <div className="desk-flip" data-size={size}>
      <time className="desk-flip__leaves" dateTime={now.toISOString()} style={style}>
        <Leaf value={hours.padStart(2, "0")} note={period} />
        <Leaf value={minutes} />
        {shows("seconds") && <SecondsLeaf />}
      </time>
      {shows("date") && <div className="desk-flip__date">{date}</div>}
    </div>
  );
}

function SecondsLeaf() {
  const [seconds, setSeconds] = useState(() => new Date().getSeconds());
  useEachSecond((at) => setSeconds(at.getSeconds()));
  return <Leaf value={twoDigits(seconds)} />;
}

/**
 * One pair of digits on two flaps. The former value stays under the falling
 * upper flap, the new one arrives with the lower flap and covers it.
 */
function Leaf({ value, note }: { value: string; note?: string }) {
  const shown = useRef(value);
  const former = useRef(value);
  if (shown.current !== value) {
    former.current = shown.current;
    shown.current = value;
  }
  const turned = former.current !== value;
  const half = (side: "top" | "bottom", text: string, flap = false) => (
    <span className="desk-flip__half" data-side={side} data-flap={flap || undefined} aria-hidden="true">
      <span>
        <b>{text}</b>
      </span>
    </span>
  );
  return (
    <span key={value} className="desk-flip__leaf">
      <span className="desk-flip__spoken">{value}</span>
      {half("top", value)}
      {half("bottom", former.current)}
      {turned && half("top", former.current, true)}
      {turned && half("bottom", value, true)}
      {note && <em>{note}</em>}
    </span>
  );
}

/** Room on the right of the two lines, for the date or the seconds. */
const STACK_SIDE = { small: 40, large: 92 };

/** Hours over minutes, filling the card. */
function Stack({ size, now, font, shows, width, height }: FaceProps) {
  const { hours, minutes } = useTime(now);
  const small = size === "small";
  const weekday = useDate(now, { weekday: small ? "short" : "long" });
  const day = useDate(now, { day: "numeric", month: small ? "short" : "long" });
  const side = shows("date") || shows("seconds");
  const pad = small ? 15 : 26;
  const gap = small ? 7 : 16;
  const line = {
    width: width - 2 * pad - (side ? STACK_SIDE[small ? "small" : "large"] : 0),
    height: (height - 2 * pad - gap) / 2,
  };
  const style = {
    gap,
    fontFamily: font.family,
    fontSize: fitTime(font, { digits: 2, colons: 0 }, line),
    fontWeight: font.weight,
    letterSpacing: `${font.tracking}em`,
  };
  return (
    <div className="desk-stack" data-size={size} data-alone={!side || undefined} style={{ padding: pad }}>
      <time className="desk-stack__time" dateTime={now.toISOString()} style={style}>
        <span>{hours.padStart(2, "0")}</span>
        <span>{minutes}</span>
      </time>
      {side && (
        <div className="desk-stack__side">
          <div
            className="desk-stack__seconds"
            style={{ fontFamily: font.family, fontSize: small ? 22 : 44, fontWeight: font.weight }}
          >
            {shows("seconds") && <Seconds font={font} />}
          </div>
          {shows("date") && (
            <div className="desk-stack__date">
              <b>{weekday}</b>
              <span>{day}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const SECONDS = Array.from({ length: 60 }, (_, second) => second);

/** The time inside a ring of sixty marks that light up with the seconds. */
function SecondsRing({ size, now, font, shows }: FaceProps) {
  const marks = useRef<SVGGElement>(null);
  const { period } = useTime(now);
  const large = size === "large";
  const date = useDate(now, { weekday: "short", day: "numeric", month: "short" });
  // Written straight to the marks: nothing for React to draw every second.
  useEachSecond((at) => {
    const seconds = at.getSeconds();
    [...(marks.current?.children ?? [])].forEach((mark, index) => mark.toggleAttribute("data-lit", index <= seconds));
  });
  return (
    <div className="desk-seconds" data-size={size}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <g ref={marks}>
          {SECONDS.map((second) => (
            <line key={second} x1="50" y1="2" x2="50" y2={7.5} transform={`rotate(${second * 6} 50 50)`} />
          ))}
        </g>
      </svg>
      <TimeText
        now={now}
        font={font}
        box={large ? { width: 188, height: 74 } : { width: 84, height: 32 }}
        withoutPeriod
      />
      {(shows("date") || period) && (
        <div className="desk-seconds__date">
          {[period, shows("date") ? date : undefined].filter(Boolean).join(" · ")}
        </div>
      )}
    </div>
  );
}

const HOUR_MARKS = Array.from({ length: 12 }, (_, index) => index);

function DialFace({ size, now, font, shows }: FaceProps) {
  const written = useDate(now, { weekday: "short", day: "numeric" });
  // `::first-letter` does not reach into a drawing.
  const date = written.charAt(0).toUpperCase() + written.slice(1);
  return (
    <div className="desk-clock-dial" style={{ fontFamily: font.family }}>
      <Dial detailed={size === "large"} seconds={shows("seconds")} date={shows("date") ? date : undefined} />
    </div>
  );
}

/** A dial whose second hand steps once a second: nothing to draw in between. */
function Dial({ detailed, seconds, date }: { detailed: boolean; seconds: boolean; date?: string }) {
  const { t } = useI18n();
  const hoursRef = useRef<SVGLineElement>(null);
  const minutesRef = useRef<SVGLineElement>(null);
  const secondsRef = useRef<SVGLineElement>(null);
  // Counted up rather than read: the hand must not sweep back at each full minute.
  const turns = useRef(new Date().getSeconds());

  useEachSecond((now) => {
    const turn = (hand: SVGLineElement | null, angle: number) => {
      if (hand) hand.style.transform = `rotate(${angle}deg)`;
    };
    turns.current += (now.getSeconds() - (turns.current % 60) + 60) % 60;
    const minutes = now.getMinutes() + now.getSeconds() / 60;
    turn(secondsRef.current, turns.current * 6);
    turn(minutesRef.current, minutes * 6);
    turn(hoursRef.current, ((now.getHours() % 12) + minutes / 60) * 30);
  });

  return (
    <div className="desk-dial" role="img" aria-label={t("desktop.kind.clock")} data-detailed={detailed || undefined}>
      <svg viewBox="0 0 100 100">
        {detailed &&
          SECONDS.filter((minute) => minute % 5 !== 0).map((minute) => (
            <line
              key={`minute-${minute}`}
              className="desk-dial__tick desk-dial__tick--minute"
              x1="50"
              y1="4"
              x2="50"
              y2="6"
              transform={`rotate(${minute * 6} 50 50)`}
            />
          ))}
        {HOUR_MARKS.map((hour) => {
          const main = hour % 3 === 0;
          return (
            <line
              key={hour}
              className="desk-dial__tick"
              data-main={main}
              x1="50"
              y1={main || detailed ? 4 : 5}
              x2="50"
              y2={main && !detailed ? 13 : 9}
              transform={`rotate(${hour * 30} 50 50)`}
            />
          );
        })}
        {detailed &&
          HOUR_MARKS.map((hour) => {
            const angle = (hour * Math.PI) / 6;
            return (
              <text
                key={`number-${hour}`}
                className="desk-dial__number"
                x={50 + Math.sin(angle) * 34.5}
                y={50 - Math.cos(angle) * 34.5}
              >
                {hour || 12}
              </text>
            );
          })}
        {date && (
          <text className="desk-dial__date" x="50" y={detailed ? 68 : 70}>
            {date}
          </text>
        )}
        <line ref={hoursRef} className="desk-dial__hand desk-dial__hand--hours" x1="50" y1="50" x2="50" y2="27" />
        <line ref={minutesRef} className="desk-dial__hand desk-dial__hand--minutes" x1="50" y1="50" x2="50" y2="16" />
        {seconds && (
          <line ref={secondsRef} className="desk-dial__hand desk-dial__hand--seconds" x1="50" y1="58" x2="50" y2="13" />
        )}
        <circle className="desk-dial__pin" cx="50" cy="50" r="3" />
      </svg>
    </div>
  );
}
