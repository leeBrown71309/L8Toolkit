import { useEffect, useMemo, useState, type CSSProperties } from "react";

import type { MessageKey } from "../i18n/messages/en";
import { backend, BACKEND_EVENTS } from "./backend";
import { isLightColor, luminance, normalizeHex, SURFACE_TOKEN_NAMES, surfaceTokens } from "./color";
import type { AccentColor, AppearanceSettings, Material, SettingsSnapshot } from "./types";
import { useBackendEvent } from "./use-backend-event";

type PresetAccent = Exclude<AccentColor, "system" | "custom">;

/** Picked to stay legible as text on both the dark and light themes. */
export const ACCENT_PRESETS: Record<PresetAccent, { labelKey: MessageKey; value: string }> = {
  ember: { labelKey: "accent.ember", value: "#ec9a55" },
  ocean: { labelKey: "accent.ocean", value: "#4c9af0" },
  jade: { labelKey: "accent.jade", value: "#3dbb8c" },
  rose: { labelKey: "accent.rose", value: "#ec6f8e" },
  iris: { labelKey: "accent.iris", value: "#8f86f2" },
  graphite: { labelKey: "accent.graphite", value: "#a3a3ad" },
};

const FALLBACK_ACCENT = ACCENT_PRESETS.ember.value;
const LIGHT_SCHEME_QUERY = "(prefers-color-scheme: light)";

const INK_DARK = "#0b0b0d";
const INK_LIGHT = "#ffffff";

/** Text color for content drawn on the accent: whichever contrasts more. */
export function inkForAccent(accent: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(accent)) return INK_LIGHT;
  const background = luminance(accent);
  const contrastWithDark = (background + 0.05) / (luminance(INK_DARK) + 0.05);
  const contrastWithLight = (1.05) / (background + 0.05);
  return contrastWithDark >= contrastWithLight ? INK_DARK : INK_LIGHT;
}

export function resolveAccent(accent: AccentColor, systemAccent: string | null, customAccent: string | null = null): string {
  if (accent === "system") return systemAccent ?? FALLBACK_ACCENT;
  if (accent === "custom") return (customAccent && normalizeHex(customAccent)) || FALLBACK_ACCENT;
  return ACCENT_PRESETS[accent].value;
}

/** "system" follows Windows; the window theme set by Rust drives the media query. */
function usePrefersLight(): boolean {
  const [prefersLight, setPrefersLight] = useState(() => window.matchMedia(LIGHT_SCHEME_QUERY).matches);
  useEffect(() => {
    const query = window.matchMedia(LIGHT_SCHEME_QUERY);
    const update = () => setPrefersLight(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return prefersLight;
}

/** What an appearance writes on the element it applies to, read by the tokens (tokens.css). */
interface Look {
  theme: "light" | "dark";
  material: Material;
  /** Read only with the light theme: folded shapes stay black otherwise. */
  compact: "follow" | "black";
  variables: Record<string, string>;
}

function lookOf(appearance: AppearanceSettings, systemAccent: string | null, prefersLight: boolean): Look {
  // A body color of the user's own decides the theme by its brightness.
  const surface = appearance.surfaceColor ? normalizeHex(appearance.surfaceColor) : null;
  const light = surface
    ? isLightColor(surface)
    : appearance.theme === "light" || (appearance.theme === "system" && prefersLight);
  const accent = resolveAccent(appearance.accent, systemAccent, appearance.customAccent);
  return {
    theme: light ? "light" : "dark",
    material: appearance.material,
    compact: appearance.compactFollowsTheme ? "follow" : "black",
    variables: {
      ...(surface ? surfaceTokens(surface) : {}),
      "--accent": accent,
      "--accent-ink": inkForAccent(accent),
    },
  };
}

/** Reflects the appearance settings on <html> for the CSS tokens. */
export function useApplyAppearance(appearance: AppearanceSettings | undefined, systemAccent: string | null): void {
  const prefersLight = usePrefersLight();

  useEffect(() => {
    if (!appearance) return;
    const root = document.documentElement;
    const look = lookOf(appearance, systemAccent, prefersLight);
    root.dataset.theme = look.theme;
    root.dataset.material = look.material;
    root.dataset.compact = look.compact;
    for (const name of SURFACE_TOKEN_NAMES) root.style.removeProperty(name);
    for (const [name, value] of Object.entries(look.variables)) root.style.setProperty(name, value);
  }, [appearance, systemAccent, prefersLight]);
}

/** Attributes that give an element, and all it holds, another appearance than the page's. */
export interface LookProps {
  "data-look": true;
  "data-theme": string;
  "data-material": string;
  style: CSSProperties;
}

export function useLook(appearance: AppearanceSettings | undefined, systemAccent: string | null): LookProps | null {
  const prefersLight = usePrefersLight();
  return useMemo(() => {
    if (!appearance) return null;
    const { theme, material, variables } = lookOf(appearance, systemAccent, prefersLight);
    return { "data-look": true, "data-theme": theme, "data-material": material, style: variables as CSSProperties };
  }, [appearance, systemAccent, prefersLight]);
}

/** Settings for windows that only need to read them (the notch). */
export function useSettingsSnapshot(): SettingsSnapshot | null {
  const [snapshot, setSnapshot] = useState<SettingsSnapshot | null>(null);

  useEffect(() => {
    backend
      .getSettings()
      .then(setSnapshot)
      .catch((error: unknown) => console.error("Cannot load settings", error));
  }, []);

  useBackendEvent<SettingsSnapshot>(BACKEND_EVENTS.settingsChanged, setSnapshot);
  return snapshot;
}
