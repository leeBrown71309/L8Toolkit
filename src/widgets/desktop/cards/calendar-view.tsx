import { CaretLeft, CaretRight } from "@phosphor-icons/react";
import { useMemo, useState, type CSSProperties } from "react";

import { useI18n } from "../../../i18n/i18n-context";
import { REGION } from "../../../shared/clock-format";
import type { WidgetSize } from "../../../shared/types";
import {
  firstDayOfWeek,
  isoWeek,
  isSameDay,
  monthGrid,
  type CalendarDay,
} from "../../status-area/items/calendar";
import { formatPercent } from "../formats";
import { arcPath, arcPlaces } from "../layout/arc";
import { yearProgress } from "../layout/year";

import "./calendar.css";

interface CalendarViewProps {
  size: WidgetSize;
  design: string;
  now: Date;
}

/** Height the weeks of a month share in the large card, and what one row never goes over. */
const MONTH_HEIGHT = 230;
const MAX_ROW_HEIGHT = 46;
const TWO_WEEKS_ROW_HEIGHT = 35;

export function CalendarView({ size, design, now }: CalendarViewProps) {
  switch (design) {
    case "week":
      return <WeekStrip now={now} />;
    case "arc":
      return <DaysArc size={size} now={now} />;
    case "dots":
      return <MonthDots size={size} now={now} />;
    case "year":
      return <Year size={size} now={now} />;
    default:
      if (size === "small") return <Today now={now} />;
      return size === "medium" ? <TwoWeeks now={now} /> : <Month now={now} />;
  }
}

function useFormats() {
  const { locale } = useI18n();
  return useMemo(
    () => ({
      weekday: new Intl.DateTimeFormat(locale, { weekday: "long" }),
      shortWeekday: new Intl.DateTimeFormat(locale, { weekday: "short" }),
      narrowWeekday: new Intl.DateTimeFormat(locale, { weekday: "narrow" }),
      month: new Intl.DateTimeFormat(locale, { month: "long" }),
      dayMonth: new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" }),
      monthYear: new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }),
    }),
    [locale],
  );
}

/** `count` weeks from the one of `now`, starting on the region's first day. */
function useWeeksFrom(now: Date, count: number): CalendarDay[][] {
  return useMemo(() => {
    const lead = (now.getDay() - firstDayOfWeek(REGION) + 7) % 7;
    return Array.from({ length: count }, (_, week) =>
      Array.from({ length: 7 }, (_, day): CalendarDay => {
        const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - lead + week * 7 + day);
        return { date, inMonth: date.getMonth() === now.getMonth() };
      }),
    );
  }, [now.toDateString(), count]);
}

function Today({ now }: { now: Date }) {
  const formats = useFormats();
  return (
    <div className="desk-today">
      <b className="desk-today__weekday">{formats.weekday.format(now)}</b>
      <strong className="desk-today__day">{now.getDate()}</strong>
      <span className="desk-today__month">{formats.month.format(now)}</span>
    </div>
  );
}

function Weeks({ weeks, now, rowHeight }: { weeks: CalendarDay[][]; now: Date; rowHeight: number }) {
  const formats = useFormats();
  return (
    <>
      <div className="desk-calendar__row desk-calendar__row--names" aria-hidden="true">
        {weeks[0]?.map(({ date }) => (
          <span key={date.getDay()}>{formats.narrowWeekday.format(date)}</span>
        ))}
      </div>
      {weeks.map((week) => (
        <div key={week[0]?.date.toDateString()} className="desk-calendar__row" style={{ height: rowHeight }}>
          {week.map(({ date, inMonth }) => (
            <span key={date.getDate()} data-out={!inMonth || undefined} data-today={isSameDay(date, now) || undefined}>
              {date.getDate()}
            </span>
          ))}
        </div>
      ))}
    </>
  );
}

/** This week and the next one. */
function TwoWeeks({ now }: { now: Date }) {
  const { t } = useI18n();
  const formats = useFormats();
  const weeks = useWeeksFrom(now, 2);
  return (
    <div className="desk-calendar">
      <div className="desk-calendar__head">
        <span className="desk-calendar__month">{formats.monthYear.format(now)}</span>
        <span className="desk-calendar__week">{t("desktop.week", { week: isoWeek(now) })}</span>
      </div>
      <Weeks weeks={weeks} now={now} rowHeight={TWO_WEEKS_ROW_HEIGHT} />
    </div>
  );
}

function Month({ now }: { now: Date }) {
  const { t } = useI18n();
  const formats = useFormats();
  // The month shown, as an offset from the current one.
  const [offset, setOffset] = useState(0);
  const shown = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const weeks = monthGrid(shown.getFullYear(), shown.getMonth(), firstDayOfWeek(REGION));
  return (
    <div className="desk-calendar">
      <div className="desk-calendar__head">
        <span className="desk-calendar__month">{formats.monthYear.format(shown)}</span>
        <span className="desk-calendar__nav">
          <button
            type="button"
            className="icon-button"
            aria-label={t("desktop.calendar.previous")}
            onClick={() => setOffset(offset - 1)}
          >
            <CaretLeft size={13} weight="bold" />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={t("desktop.calendar.next")}
            onClick={() => setOffset(offset + 1)}
          >
            <CaretRight size={13} weight="bold" />
          </button>
        </span>
      </div>
      <Weeks weeks={weeks} now={now} rowHeight={Math.min(MAX_ROW_HEIGHT, Math.floor(MONTH_HEIGHT / weeks.length))} />
    </div>
  );
}

/** The date written large, over the days of the week. */
function WeekStrip({ now }: { now: Date }) {
  const formats = useFormats();
  const [week = []] = useWeeksFrom(now, 1);
  return (
    <div className="desk-week">
      <div className="desk-week__title">
        <span>{formats.month.format(now)}</span>
        <b>{now.getDate()}</b>
      </div>
      <div className="desk-week__days">
        {week.map(({ date, inMonth }) => (
          <span key={date.getDay()} data-today={isSameDay(date, now) || undefined} data-out={!inMonth || undefined}>
            <small>{formats.shortWeekday.format(date).replace(".", "")}</small>
            {date.getDate()}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Width of the arc and how much it rises, then where its top stands in the card. */
const ARCS = {
  small: { width: 112, rise: 14, top: 112 },
  medium: { width: 248, rise: 20, top: 88 },
  large: { width: 252, rise: 34, top: 176 },
};

/** The week on an arc, the day in its light; the large one also turns to the month. */
function DaysArc({ size, now }: { size: WidgetSize; now: Date }) {
  const { t } = useI18n();
  const formats = useFormats();
  const [view, setView] = useState<"week" | "month">("week");
  // Weeks or months away from now.
  const [offset, setOffset] = useState(0);
  const large = size === "large";
  const monthly = large && view === "month";
  const shown = monthly
    ? new Date(now.getFullYear(), now.getMonth() + offset, 1)
    : new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset * 7);
  const [week = []] = useWeeksFrom(shown, 1);
  const { width, rise, top } = ARCS[large ? "large" : size === "small" ? "small" : "medium"];
  const places = arcPlaces(7, width, rise);
  const turnTo = (next: "week" | "month") => {
    setView(next);
    setOffset(0);
  };

  const days = (
    <div className="desk-arc__days" style={{ top, width, height: rise, marginLeft: -width / 2 }}>
      {size !== "small" && (
        <svg width={width} height={rise} aria-hidden="true">
          <path d={arcPath(width, rise)} />
        </svg>
      )}
      {week.map(({ date }, index) => {
        const { x, y, tilt } = places[index] ?? { x: 0, y: 0, tilt: 0 };
        const style: CSSProperties = { transform: `translate(${x}px, ${y}px) rotate(${tilt}deg)` };
        return (
          <span key={date.getDay()} className="desk-arc__day" data-today={isSameDay(date, now) || undefined} style={style}>
            {size !== "small" && (
              <>
                <small>{formats.narrowWeekday.format(date)}</small>
                {date.getDate()}
              </>
            )}
          </span>
        );
      })}
    </div>
  );

  if (!large) {
    return (
      <div className="desk-arc" data-size={size}>
        {size === "small" && <b className="desk-arc__weekday">{formats.weekday.format(now)}</b>}
        <strong className="desk-arc__title">{size === "small" ? now.getDate() : formats.dayMonth.format(now)}</strong>
        {days}
      </div>
    );
  }
  const weeks = monthGrid(shown.getFullYear(), shown.getMonth(), firstDayOfWeek(REGION));
  return (
    <div className="desk-arc" data-size={size} data-view={view}>
      <div className="desk-arc__views" role="radiogroup" aria-label={t("desktop.calendar.view")}>
        {(["week", "month"] as const).map((option) => (
          <button key={option} type="button" role="radio" aria-checked={view === option} onClick={() => turnTo(option)}>
            {t(`desktop.calendar.view.${option}`)}
          </button>
        ))}
      </div>
      <strong className="desk-arc__title">{(monthly ? formats.monthYear : formats.dayMonth).format(shown)}</strong>
      {monthly ? (
        <div className="desk-arc__month">
          {weeks[0]?.map(({ date }) => (
            <i key={date.getDay()}>{formats.narrowWeekday.format(date)}</i>
          ))}
          {weeks.flat().map(({ date, inMonth }) => (
            <span
              key={date.toDateString()}
              data-out={!inMonth || undefined}
              data-today={isSameDay(date, now) || undefined}
            >
              {date.getDate()}
            </span>
          ))}
        </div>
      ) : (
        days
      )}
      <div className="desk-arc__foot">
        <button
          type="button"
          className="icon-button"
          aria-label={t(monthly ? "desktop.calendar.previous" : "desktop.calendar.previousWeek")}
          onClick={() => setOffset(offset - 1)}
        >
          <CaretLeft size={14} weight="bold" />
        </button>
        <button type="button" className="desk-arc__back" disabled={offset === 0} onClick={() => setOffset(0)}>
          {offset === 0 ? t("desktop.week", { week: isoWeek(now) }) : t("desktop.calendar.today")}
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={t(monthly ? "desktop.calendar.next" : "desktop.calendar.nextWeek")}
          onClick={() => setOffset(offset + 1)}
        >
          <CaretRight size={14} weight="bold" />
        </button>
      </div>
    </div>
  );
}

/** The month in dots: the days gone by are full, those to come hollow. */
function MonthDots({ size, now }: { size: WidgetSize; now: Date }) {
  const formats = useFormats();
  const weeks = monthGrid(now.getFullYear(), now.getMonth(), firstDayOfWeek(REGION));
  const today = now.getDate();
  const dots = (
    <div className="desk-month-dots__grid" aria-hidden="true">
      {weeks.flat().map(({ date, inMonth }) => {
        const day = date.getDate();
        const state = !inMonth ? "out" : day === today ? "today" : day < today ? "past" : "coming";
        return <i key={date.toDateString()} data-state={state} />;
      })}
    </div>
  );
  return (
    <div className="desk-month-dots" data-size={size}>
      <div className="desk-month-dots__date">
        <strong>{today}</strong>
        <span>
          <b>{size === "small" ? formats.shortWeekday.format(now) : formats.weekday.format(now)}</b>
          {size !== "small" && <small>{formats.month.format(now)}</small>}
        </span>
      </div>
      {dots}
    </div>
  );
}

/** How much of the year is behind: one dot per week. */
function Year({ size, now }: { size: WidgetSize; now: Date }) {
  const { t, locale } = useI18n();
  const { share, daysLeft, week, weeks } = yearProgress(now);
  return (
    <div className="desk-year" data-size={size}>
      <div className="desk-year__head">
        <b>{now.getFullYear()}</b>
        <span>{formatPercent(share, locale)}</span>
      </div>
      <div className="desk-year__weeks" aria-hidden="true">
        {Array.from({ length: weeks }, (_, index) => (
          <i key={index} data-state={index < week ? "past" : index === week ? "now" : "coming"} />
        ))}
      </div>
      {size !== "small" && <div className="desk-year__left">{t("desktop.year.left", { count: String(daysLeft) })}</div>}
    </div>
  );
}
