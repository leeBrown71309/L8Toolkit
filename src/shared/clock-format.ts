/** Windows' regional format decides 24 h or 12 h and the week's first day. */
export const REGION = typeof navigator === "undefined" ? "en-US" : navigator.language;

function usesTwelveHours(): boolean {
  return new Intl.DateTimeFormat(REGION, { hour: "numeric" }).resolvedOptions().hourCycle?.startsWith("h1") ?? false;
}

/** The app's language for words, the region for the clock style. */
export function timeFormat(locale: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(`${locale}-u-hc-${usesTwelveHours() ? "h12" : "h23"}`, {
    hour: "numeric",
    minute: "2-digit",
  });
}
