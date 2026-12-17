/** Where a day stands in its year. Pure. */
const DAY_MS = 86_400_000;

export interface YearProgress {
  /** Share of the year gone by, 0 to 100. */
  share: number;
  /** Full days after this one. */
  daysLeft: number;
  /** Weeks of seven days from January 1st, from 0. */
  week: number;
  weeks: number;
}

export function yearProgress(now: Date): YearProgress {
  // In UTC, where every day lasts 24 hours.
  const dayNumber = (year: number, month: number, day: number) => Date.UTC(year, month, day) / DAY_MS;
  const start = dayNumber(now.getFullYear(), 0, 1);
  const days = dayNumber(now.getFullYear() + 1, 0, 1) - start;
  const day = dayNumber(now.getFullYear(), now.getMonth(), now.getDate()) - start;
  // The 365th day, and a leap year's 366th, close the last week.
  const weeks = 52;
  return {
    share: ((day + now.getHours() / 24) / days) * 100,
    daysLeft: days - day - 1,
    week: Math.min(weeks - 1, Math.floor(day / 7)),
    weeks,
  };
}
