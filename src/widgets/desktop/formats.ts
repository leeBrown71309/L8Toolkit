/** Numbers as the widgets write them, in the app's language. */
const KILO = 1024;
const BYTE_UNITS = ["kilobyte", "megabyte", "gigabyte", "terabyte"] as const;

function scaled(bytes: number): { value: number; unit: (typeof BYTE_UNITS)[number] } {
  let value = Math.max(0, bytes) / KILO;
  let index = 0;
  while (value >= 1000 && index < BYTE_UNITS.length - 1) {
    value /= KILO;
    index += 1;
  }
  return { value, unit: BYTE_UNITS[index] ?? "terabyte" };
}

/** "124 GB", "1.8 TB": as Explorer counts, with a decimal only for small numbers. */
export function formatBytes(bytes: number, locale: string): string {
  const { value, unit } = scaled(bytes);
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit,
    unitDisplay: "short",
    maximumFractionDigits: value < 10 ? 1 : 0,
  }).format(value);
}

/** "2.4 MB/s". */
export function formatRate(bytesPerSecond: number, locale: string): string {
  const { value, unit } = scaled(bytesPerSecond);
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: `${unit}-per-second`,
    unitDisplay: "short",
    maximumFractionDigits: value < 10 ? 1 : 0,
  }).format(value);
}

export function formatPercent(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(value / 100);
}

/** "12°", never "-0°". */
export function formatDegrees(value: number): string {
  return `${Math.round(value) || 0}°`;
}

/** "2 h 15 min", "3 d 4 h": two units say enough. */
export function formatDuration(minutes: number, locale: string): string {
  const part = (value: number, unit: string) =>
    new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "short" }).format(value);
  const whole = Math.round(minutes);
  const days = Math.floor(whole / 1440);
  const hours = Math.floor((whole % 1440) / 60);
  const rest = whole % 60;
  if (days > 0) return hours === 0 ? part(days, "day") : `${part(days, "day")} ${part(hours, "hour")}`;
  if (hours === 0) return part(rest, "minute");
  return rest === 0 ? part(hours, "hour") : `${part(hours, "hour")} ${part(rest, "minute")}`;
}

/** Share of a whole, 0 to 100. */
export function shareOf(part: number, whole: number): number {
  return whole > 0 ? Math.min(100, Math.max(0, (part / whole) * 100)) : 0;
}
