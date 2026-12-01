import { getCurrentWindow } from "@tauri-apps/api/window";
import { lazy, Suspense, type ReactNode } from "react";

import { guessLocale, I18nProvider } from "../i18n/i18n-context";
import { useSettingsSnapshot } from "../shared/appearance";
import { isTauriRuntime } from "../shared/backend";

export type WindowKind = "notch" | "settings" | "dock" | "dock-popover" | "status-area";

const NAMED_WINDOWS = new Set<string>(["settings", "dock", "dock-popover", "status-area"]);

function isNamedWindow(label: string | null): label is Exclude<WindowKind, "notch"> {
  return label !== null && NAMED_WINDOWS.has(label);
}

// Each window only downloads the code it renders.
const NotchApp = lazy(() => import("../widgets/notch/notch-app").then((module) => ({ default: module.NotchApp })));
const SettingsApp = lazy(() => import("../settings/settings-app").then((module) => ({ default: module.SettingsApp })));
const DockApp = lazy(() => import("../widgets/dock/dock-app").then((module) => ({ default: module.DockApp })));
const DockPopover = lazy(() =>
  import("../widgets/dock/popover/dock-popover").then((module) => ({ default: module.DockPopover })),
);

const StatusAreaApp = lazy(() =>
  import("../widgets/status-area/status-area-app").then((module) => ({ default: module.StatusAreaApp })),
);

/** Same bundle, several windows: the Tauri window label decides what to render. */
export function resolveWindowKind(): WindowKind {
  const label = isTauriRuntime
    ? getCurrentWindow().label
    : new URLSearchParams(window.location.search).get("window");
  return isNamedWindow(label) ? label : "notch";
}

/** Both windows speak the language chosen in the settings, live. */
function LanguageBoundary({ children }: { children: ReactNode }) {
  const snapshot = useSettingsSnapshot();
  return <I18nProvider locale={snapshot?.effectiveLanguage ?? guessLocale()}>{children}</I18nProvider>;
}

export function WindowRouter({ windowKind }: { windowKind: WindowKind }) {
  return (
    <LanguageBoundary>
      <Suspense fallback={null}>
        {windowKind === "settings" ? (
          <SettingsApp />
        ) : windowKind === "dock" ? (
          <DockApp />
        ) : windowKind === "dock-popover" ? (
          <DockPopover />
        ) : windowKind === "status-area" ? (
          <StatusAreaApp />
        ) : (
          <NotchApp />
        )}
      </Suspense>
    </LanguageBoundary>
  );
}
