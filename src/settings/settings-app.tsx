import { WarningCircle } from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";

import appIcon from "../assets/app-icon.png";
import { useI18n } from "../i18n/i18n-context";
import { useApplyAppearance } from "../shared/appearance";
import { backend, BACKEND_EVENTS } from "../shared/backend";
import { useBackendEvent } from "../shared/use-backend-event";
import { SettingsNav } from "./components/settings-nav";
import { isSectionKey, type SectionKey } from "./navigation";
import { DesktopAnimationsSection } from "./sections/desktop-animations-section";
import { DesktopAppearanceSection } from "./sections/desktop-appearance-section";
import { DesktopSection } from "./sections/desktop-section";
import { DockAnimationsSection } from "./sections/dock-animations-section";
import { StatusAppearanceSection } from "./sections/status-appearance-section";
import { StatusAreaSection } from "./sections/status-area-section";
import { DockAppearanceSection } from "./sections/dock-appearance-section";
import { DockSection } from "./sections/dock-section";
import { NotchAppearanceSection } from "./sections/notch-appearance-section";
import { NotchSection } from "./sections/notch-section";
import { DisplaysSection } from "./sections/displays-section";
import { GeneralSection } from "./sections/general-section";
import { MusicSection } from "./sections/music-section";
import { QuickAccentSection } from "./sections/quick-accent-section";
import { RecentsSection } from "./sections/recents-section";
import { SpotlightSection } from "./sections/spotlight-section";
import { TimerSection } from "./sections/timer-section";
import { UpdatesSection } from "./sections/updates-section";
import { useSettingsController } from "./use-settings-controller";
import { useUpdateState } from "./use-update-state";

import "./settings.css";

/** The tray opens the window on a section with `?section=updates`. */
function initialSection(): SectionKey {
  const requested = new URLSearchParams(window.location.search).get("section");
  return isSectionKey(requested) ? requested : "spotlight";
}

export function SettingsApp() {
  const { t } = useI18n();
  const controller = useSettingsController();
  const [section, setSection] = useState<SectionKey>(initialSection);
  const updates = useUpdateState();
  const updatePending = updates.state.status === "available";
  // Already open: the tray asks for a section through an event instead.
  useBackendEvent<string>(BACKEND_EVENTS.settingsNavigate, (requested) => {
    if (isSectionKey(requested)) setSection(requested);
  });
  const { snapshot, error } = controller;
  // Settings has its own theme, always opaque, in the notch's accent.
  const notchAppearance = snapshot?.settings.appearance;
  const appTheme = snapshot?.settings.appTheme;
  const appAppearance = useMemo(
    () => (notchAppearance && appTheme ? { ...notchAppearance, theme: appTheme, material: "solid" as const, surfaceColor: null } : undefined),
    [notchAppearance, appTheme],
  );
  useApplyAppearance(appAppearance, snapshot?.systemAccentColor ?? null);

  // The window opens hidden (no white flash): reveal it once the real content
  // and the theme are in place, not on the loading skeleton.
  const contentReady = snapshot !== null || error !== null;
  useEffect(() => {
    if (!contentReady) return;
    const timer = window.setTimeout(() => {
      backend.settingsWindowReady().catch((revealError: unknown) => console.error("Cannot show the window", revealError));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [contentReady]);

  return (
    <div className="settings">
      <aside className="settings-nav">
        <div className="settings-brand">
          <img src={appIcon} width={34} height={34} alt="" />
          <div>
            <div className="settings-brand__name">L8 Toolkit</div>
            <div className="settings-brand__meta">
              {snapshot?.status.devBuild ? t("settings.devBuild") : t("settings.tagline")}
            </div>
          </div>
        </div>
        <SettingsNav section={section} updatePending={updatePending} onSelect={setSection} />
      </aside>

      <main className="settings-main">
        <div className="settings-main__inner">
          {error && (
            <div className="settings-banner" role="alert">
              <WarningCircle size={16} weight="fill" />
              {error}
            </div>
          )}
          {!snapshot ? (
            <div className="settings-skeleton" aria-busy="true" aria-label={t("settings.loading")}>
              <div className="settings-skeleton__title" />
              <div className="settings-skeleton__group" />
              <div className="settings-skeleton__group" />
            </div>
          ) : (
            <>
              {section === "spotlight" && (
                <SpotlightSection snapshot={snapshot} controller={controller} />
              )}
              {section === "music" && <MusicSection snapshot={snapshot} controller={controller} />}
              {section === "timer" && <TimerSection snapshot={snapshot} controller={controller} />}
              {section === "recents" && <RecentsSection snapshot={snapshot} controller={controller} />}
              {section === "displays" && <DisplaysSection snapshot={snapshot} controller={controller} />}
              {section === "quickAccent" && <QuickAccentSection snapshot={snapshot} controller={controller} />}
              {section === "notch" && <NotchSection snapshot={snapshot} controller={controller} />}
              {section === "notchAppearance" && <NotchAppearanceSection snapshot={snapshot} controller={controller} />}
              {section === "statusArea" && <StatusAreaSection snapshot={snapshot} controller={controller} />}
              {section === "statusAppearance" && <StatusAppearanceSection snapshot={snapshot} controller={controller} />}
              {section === "dock" && <DockSection snapshot={snapshot} controller={controller} />}
              {section === "dockAppearance" && <DockAppearanceSection snapshot={snapshot} controller={controller} />}
              {section === "dockAnimations" && <DockAnimationsSection snapshot={snapshot} controller={controller} />}
              {section === "desktop" && <DesktopSection snapshot={snapshot} controller={controller} />}
              {section === "desktopAppearance" && <DesktopAppearanceSection snapshot={snapshot} controller={controller} />}
              {section === "desktopAnimations" && <DesktopAnimationsSection snapshot={snapshot} controller={controller} />}
              {section === "general" && <GeneralSection snapshot={snapshot} controller={controller} />}
              {section === "updates" && <UpdatesSection snapshot={snapshot} updates={updates} controller={controller} />}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
