import type { WidgetTab } from "../../shared/types";

/** Widget order in the notch, for the widgets that are turned on. */
export const TAB_ORDER: WidgetTab[] = ["search", "music", "timer", "recents", "displays"];

/**
 * The tab an Alt+digit press asks for: Alt+1 is the first tab shown, Alt+2
 * the second... whichever widgets are turned off. Read from the physical key
 * (`KeyboardEvent.code`): on AZERTY the "3" key types `"`, so `event.key`
 * would never be a digit without Shift.
 */
export function tabForKeyCode(code: string, tabs: readonly WidgetTab[]): WidgetTab | undefined {
  const match = /^(?:Digit|Numpad)([1-9])$/.exec(code);
  if (!match) return undefined;
  return tabs[Number(match[1]) - 1];
}

/** The digit that goes with a tab where it stands now, for hints: Alt+3. */
export function tabNumber(tab: WidgetTab, tabs: readonly WidgetTab[]): number {
  return tabs.indexOf(tab) + 1;
}
