import { CaretLeft, CaretRight } from "@phosphor-icons/react";
import { useMemo, useState } from "react";

import { useI18n } from "../../../i18n/i18n-context";
import { PanelLink } from "../status-controls";
import { firstDayOfWeek, isoWeek, isSameDay, monthGrid } from "./calendar";

/** Windows' regional format decides 24 h or 12 h and the week's first day. */
const REGION = typeof navigator === "undefined" ? "en-US" : navigator.language;

function timeFormat(locale: string) {
  // The app's language for words, the region for the clock style.
  return new Intl.DateTimeFormat(`${locale}-u-hc-${usesTwelveHours() ? "h12" : "h23"}`, {
    hour: "numeric",
    minute: "2-digit",
  });
}

function usesTwelveHours(): boolean {
  return new Intl.DateTimeFormat(REGION, { hour: "numeric" }).resolvedOptions().hourCycle?.startsWith("h1") ?? false;
}

export function ClockPill({ now, showDate }: { now: Date; showDate: boolean }) {
  const { locale } = useI18n();
  const date = useMemo(
    () => new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" }),
    [locale],
  );
  const time = useMemo(() => timeFormat(locale), [locale]);
  return (
    <span className="status-item__text status-item__text--clock">
      {showDate && <span className="status-item__date">{date.format(now)}</span>}
      <time dateTime={now.toISOString()}>{time.format(now)}</time>
    </span>
  );
}

export function ClockSummary({ now }: { now: Date }) {
  const { locale } = useI18n();
  const text = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(now);
  return <span className="status-summary__line status-summary__line--capitalized">{text}</span>;
}

export function ClockPanel({ now }: { now: Date }) {
  const { t, locale } = useI18n();
  // The month shown, as an offset from the current one (arrows move it).
  const [offset, setOffset] = useState(0);
  const [direction, setDirection] = useState<"back" | "forward">("forward");
  const firstDay = useMemo(() => firstDayOfWeek(REGION), []);
  const shown = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const weeks = monthGrid(shown.getFullYear(), shown.getMonth(), firstDay);

  const formats = useMemo(
    () => ({
      time: timeFormat(locale),
      longDate: new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
      month: new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }),
      weekday: new Intl.DateTimeFormat(locale, { weekday: "narrow" }),
      fullDay: new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }),
    }),
    [locale],
  );

  const move = (step: -1 | 1) => {
    setDirection(step > 0 ? "forward" : "back");
    setOffset((current) => current + step);
  };

  return (
    <div className="status-panel__body">
      <div className="clock-hero">
        <span className="clock-hero__time">{formats.time.format(now)}</span>
        <span className="clock-hero__date">{formats.longDate.format(now)}</span>
        <span className="clock-hero__week">{t("status.clock.week", { number: isoWeek(now) })}</span>
      </div>

      <section className="calendar" aria-label={formats.month.format(shown)}>
        <header className="calendar__header">
          <span className="calendar__month">{formats.month.format(shown)}</span>
          <span className="calendar__nav">
            {offset !== 0 && (
              <button type="button" className="calendar__today" onClick={() => {
                setDirection(offset > 0 ? "back" : "forward");
                setOffset(0);
              }}>
                {t("status.clock.today")}
              </button>
            )}
            <button type="button" className="status-icon-button" aria-label={t("status.clock.previousMonth")} onClick={() => move(-1)}>
              <CaretLeft size={14} weight="bold" />
            </button>
            <button type="button" className="status-icon-button" aria-label={t("status.clock.nextMonth")} onClick={() => move(1)}>
              <CaretRight size={14} weight="bold" />
            </button>
          </span>
        </header>
        <div className="calendar__weekdays" aria-hidden="true">
          {weeks[0]?.map((day) => <span key={day.date.getDay()}>{formats.weekday.format(day.date)}</span>)}
        </div>
        {/* Keyed by month: each new month slides in from the side it comes from. */}
        <div key={offset} className="calendar__grid" data-direction={direction} role="grid">
          {weeks.map((week) => (
            <div key={week[0]?.date.toDateString()} className="calendar__week" role="row">
              {week.map((day) => (
                <span
                  key={day.date.toDateString()}
                  role="gridcell"
                  className="calendar__day"
                  data-outside={!day.inMonth || undefined}
                  data-today={isSameDay(day.date, now) || undefined}
                  aria-label={formats.fullDay.format(day.date)}
                  aria-current={isSameDay(day.date, now) ? "date" : undefined}
                >
                  {day.date.getDate()}
                </span>
              ))}
            </div>
          ))}
        </div>
      </section>

      <PanelLink page="dateTime" label={t("status.clock.settings")} />
    </div>
  );
}
