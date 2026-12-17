import { getCurrentWindow } from "@tauri-apps/api/window";
import { lazy, Suspense, type ReactNode } from "react";

import { guessLocale, I18nProvider } from "../i18n/i18n-context";
import { useSettingsSnapshot } from "../shared/appearance";
import { isTauriRuntime } from "../shared/backend";

import { windowKindForLabel, type WindowKind } from "./window-kind";

export type { WindowKind };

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

const DesktopApp = lazy(() =>
  import("../widgets/desktop/desktop-app").then((module) => ({ default: module.DesktopApp })),
);

/** Same bundle, several windows: the Tauri window label decides what to render. */
export function resolveWindowKind(): WindowKind {
  const label = isTauriRuntime
    ? getCurrentWindow().label
    : new URLSearchParams(window.location.search).get("window");
  return windowKindForLabel(label);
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
        ) : windowKind === "desktop" ? (
          <DesktopApp />
        ) : (
          <NotchApp />
        )}
      </Suspense>
    </LanguageBoundary>
  );
}
