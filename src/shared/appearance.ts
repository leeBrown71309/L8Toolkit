import { useEffect, useState } from "react";

import type { MessageKey } from "../i18n/messages/en";
import { backend, BACKEND_EVENTS } from "./backend";
import { isLightColor, luminance, normalizeHex, SURFACE_TOKEN_NAMES, surfaceTokens } from "./color";
import type { AccentColor, AppearanceSettings, SettingsSnapshot } from "./types";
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

/** Reflects the appearance settings on <html> for the CSS tokens. */
export function useApplyAppearance(appearance: AppearanceSettings | undefined, systemAccent: string | null): void {
  const prefersLight = usePrefersLight();

  useEffect(() => {
    if (!appearance) return;
    const root = document.documentElement;
    // A body color of the user's own decides the theme by its brightness.
    const surface = appearance.surfaceColor ? normalizeHex(appearance.surfaceColor) : null;
    const light = surface
      ? isLightColor(surface)
      : appearance.theme === "light" || (appearance.theme === "system" && prefersLight);
    root.dataset.theme = light ? "light" : "dark";
    if (surface) {
      for (const [name, value] of Object.entries(surfaceTokens(surface))) root.style.setProperty(name, value);
    } else {
      for (const name of SURFACE_TOKEN_NAMES) root.style.removeProperty(name);
    }
    root.dataset.material = appearance.material;
    // Read only with the light theme (tokens.css): folded shapes stay black otherwise.
    root.dataset.compact = appearance.compactFollowsTheme ? "follow" : "black";
    const accent = resolveAccent(appearance.accent, systemAccent, appearance.customAccent);
    root.style.setProperty("--accent", accent);
    root.style.setProperty("--accent-ink", inkForAccent(accent));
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
