/** A day cell of the month grid. */
export interface CalendarDay {
  date: Date;
  /** Part of the month shown (the others fill the first and last weeks). */
  inMonth: boolean;
}

const DAYS_PER_WEEK = 7;
const MS_PER_DAY = 86_400_000;

/** JavaScript's day numbers: 0 = Sunday ... 6 = Saturday. */
export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/**
 * The weeks of a month (`month`: 0-11), each starting on `firstDay`, with
 * the neighbouring months' days filling the first and last weeks.
 */
export function monthGrid(year: number, month: number, firstDay: WeekdayIndex): CalendarDay[][] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() - firstDay + DAYS_PER_WEEK) % DAYS_PER_WEEK;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const weekCount = Math.ceil((lead + daysInMonth) / DAYS_PER_WEEK);
  const weeks: CalendarDay[][] = [];
  for (let week = 0; week < weekCount; week += 1) {
    const days: CalendarDay[] = [];
    for (let weekday = 0; weekday < DAYS_PER_WEEK; weekday += 1) {
      // Built from the date parts, never by adding milliseconds: daylight
      // saving days are not 24 hours long.
      const date = new Date(year, month, 1 - lead + week * DAYS_PER_WEEK + weekday);
      days.push({ date, inMonth: date.getMonth() === ((month % 12) + 12) % 12 });
    }
    weeks.push(days);
  }
  return weeks;
}

/** ISO 8601 week number (weeks start on Monday, week 1 holds the first Thursday). */
export function isoWeek(date: Date): number {
  const day = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const weekday = day.getUTCDay() || DAYS_PER_WEEK;
  day.setUTCDate(day.getUTCDate() + 4 - weekday);
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  return Math.ceil(((day.getTime() - yearStart) / MS_PER_DAY + 1) / DAYS_PER_WEEK);
}

export function isSameDay(left: Date, right: Date): boolean {
  return (
    left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate()
  );
}

/** The first day of the week where the user lives (Monday in France, Sunday in the US). */
export function firstDayOfWeek(languageTag: string): WeekdayIndex {
  try {
    const locale = new Intl.Locale(languageTag) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const info = locale.getWeekInfo?.() ?? locale.weekInfo;
    // Intl counts 1 = Monday ... 7 = Sunday.
    if (info) return (info.firstDay % DAYS_PER_WEEK) as WeekdayIndex;
  } catch (error) {
    console.warn("Cannot read the first day of the week", error);
  }
  return languageTag.toLowerCase().startsWith("en-us") ? 0 : 1;
}
