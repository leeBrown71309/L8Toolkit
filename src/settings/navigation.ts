import {
  ArrowsClockwise,
  ClockCounterClockwise,
  MagnifyingGlass,
  Monitor,
  MusicNotesSimple,
  Palette,
  SlidersHorizontal,
  Sparkle,
  TextAa,
  Timer,
  WifiHigh,
} from "@phosphor-icons/react";
import type { ComponentType } from "react";

import type { MessageKey } from "../i18n/messages/en";
import { DesktopGlyph, DockGlyph, NotchGlyph, StatusGlyph } from "./components/nav-glyphs";

export type SectionKey =
  | "general"
  | "notch"
  | "notchAppearance"
  | "dockAppearance"
  | "dockAnimations"
  | "spotlight"
  | "music"
  | "timer"
  | "recents"
  | "displays"
  | "quickAccent"
  | "statusArea"
  | "statusAppearance"
  | "dock"
  | "desktop"
  | "desktopAppearance"
  | "desktopAnimations"
  | "updates";

/** Phosphor icons and the custom glyphs share this shape. */
export type NavigationIcon = ComponentType<{ size?: number }>;

export interface NavigationItem {
  key: SectionKey;
  labelKey: MessageKey;
  icon: NavigationIcon;
  /** A small caption above this item, opening a sub-list (the notch's modules). */
  captionKey?: MessageKey;
}

export type NavigationGroupKey = "notch" | "statusArea" | "dock" | "desktop";

/** Features grouped by where they live on screen; each group folds. */
export interface NavigationGroup {
  key: NavigationGroupKey;
  labelKey: MessageKey;
  icon: NavigationIcon;
  items: NavigationItem[];
}

export const NAVIGATION_GROUPS: NavigationGroup[] = [
  {
    key: "notch",
    labelKey: "nav.group.notch",
    icon: NotchGlyph,
    items: [
      // The notch itself first, then its modules, then how it looks.
      { key: "notch", labelKey: "nav.notch", icon: NotchGlyph },
      { key: "spotlight", labelKey: "nav.spotlight", icon: MagnifyingGlass, captionKey: "nav.notchModules" },
      { key: "music", labelKey: "nav.music", icon: MusicNotesSimple },
      { key: "timer", labelKey: "nav.timer", icon: Timer },
      { key: "recents", labelKey: "nav.recents", icon: ClockCounterClockwise },
      { key: "displays", labelKey: "nav.displays", icon: Monitor },
      { key: "quickAccent", labelKey: "nav.quickAccent", icon: TextAa },
      // Appearance last, as in the other groups: it only holds the look.
      { key: "notchAppearance", labelKey: "nav.notchAppearance", icon: Palette, captionKey: "nav.notchLook" },
    ],
  },
  {
    key: "statusArea",
    labelKey: "nav.group.statusArea",
    icon: StatusGlyph,
    items: [
      { key: "statusArea", labelKey: "nav.statusArea", icon: WifiHigh },
      { key: "statusAppearance", labelKey: "nav.statusAppearance", icon: Palette },
    ],
  },
  {
    key: "dock",
    labelKey: "nav.group.dock",
    icon: DockGlyph,
    items: [
      { key: "dock", labelKey: "nav.dock", icon: DockGlyph },
      { key: "dockAppearance", labelKey: "nav.dockAppearance", icon: Palette },
      { key: "dockAnimations", labelKey: "nav.dockAnimations", icon: Sparkle },
    ],
  },
  {
    key: "desktop",
    labelKey: "nav.group.desktop",
    icon: DesktopGlyph,
    items: [
      { key: "desktop", labelKey: "nav.desktop", icon: DesktopGlyph },
      { key: "desktopAppearance", labelKey: "nav.desktopAppearance", icon: Palette },
      { key: "desktopAnimations", labelKey: "nav.desktopAnimations", icon: Sparkle },
    ],
  },
];

/** App-wide sections, below the groups. */
export const NAVIGATION_FOOTER: NavigationItem[] = [
  { key: "general", labelKey: "nav.general", icon: SlidersHorizontal },
  { key: "updates", labelKey: "nav.updates", icon: ArrowsClockwise },
];

const SECTION_KEYS = new Set<string>([
  ...NAVIGATION_GROUPS.flatMap(({ items }) => items.map(({ key }) => key)),
  ...NAVIGATION_FOOTER.map(({ key }) => key),
]);

export function isSectionKey(value: unknown): value is SectionKey {
  return typeof value === "string" && SECTION_KEYS.has(value);
}

/** The group holding a section, or null for the app-wide ones. */
export function groupOfSection(section: SectionKey): NavigationGroupKey | null {
  return NAVIGATION_GROUPS.find(({ items }) => items.some(({ key }) => key === section))?.key ?? null;
}
