import { SquaresFour } from "@phosphor-icons/react";

import { useI18n } from "../../i18n/i18n-context";
import { backend, describeError } from "../../shared/backend";
import type { DesktopDisplayMode, DesktopSettings, SettingsSnapshot, TemperatureUnit } from "../../shared/types";
import { CityPicker } from "../components/city-picker";
import { SectionHeader, Segmented, Select, SettingRow, SettingsGroup, Toggle } from "../components/controls";
import { HotkeyRecorder } from "../components/hotkey-recorder";
import type { SettingsController } from "../use-settings-controller";

/** What lyrics can be translated into (same list in lyrics.rs). */
const LYRICS_LANGUAGES = ["fr", "en", "es", "pt", "de", "it", "nl", "ar", "tr", "ru", "ja", "ko", "zh-CN"] as const;

interface DesktopSectionProps {
  snapshot: SettingsSnapshot;
  controller: SettingsController;
}

/** The desktop widgets: what is shown, and where it stands among the windows. */
export function DesktopSection({ snapshot, controller }: DesktopSectionProps) {
  const { t, locale } = useI18n();
  const { desktop } = snapshot.settings;
  const { desktopHotkeyError } = snapshot.status;
  const off = !desktop.enabled;
  const update = (patch: Partial<DesktopSettings>) =>
    controller.updateSettings((settings) => ({ ...settings, desktop: { ...settings.desktop, ...patch } }));
  const arrange = () =>
    backend.desktopSetEditing(true).catch((error: unknown) => controller.reportError(describeError(error)));
  const modes: { value: DesktopDisplayMode; label: string }[] = [
    { value: "fixed", label: t("desktopSettings.mode.fixed") },
    { value: "onDemand", label: t("desktopSettings.mode.onDemand") },
  ];

  const units: { value: TemperatureUnit; label: string }[] = [
    { value: "celsius", label: "°C" },
    { value: "fahrenheit", label: "°F" },
  ];

  const languageNames = new Intl.DisplayNames(locale, { type: "language" });
  const named = (code: string) => {
    const name = languageNames.of(code) ?? code;
    return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
  };
  const languages = [
    { value: "", label: t("desktopSettings.lyrics.language.app") },
    ...LYRICS_LANGUAGES.map((code) => ({ value: code as string, label: named(code) })),
  ];

  return (
    <>
      <SectionHeader title={t("desktopSettings.title")} description={t("desktopSettings.description")} />

      <SettingsGroup title={t("desktopSettings.group")}>
        <SettingRow
          label={t("desktopSettings.enable")}
          description={t("desktopSettings.enable.description")}
          control={
            <Toggle
              label={t("desktopSettings.enable")}
              checked={desktop.enabled}
              onChange={(enabled) => update({ enabled })}
            />
          }
        />
        <SettingRow
          label={t("desktopSettings.arrange")}
          description={t("desktopSettings.arrange.description")}
          disabled={off}
          control={
            <button type="button" className="button" disabled={off} onClick={() => void arrange()}>
              <SquaresFour size={15} />
              {t("desktopSettings.arrange.button")}
            </button>
          }
        />
        <SettingRow
          label={t("desktopSettings.lock")}
          description={t("desktopSettings.lock.description")}
          disabled={off}
          control={
            <Toggle
              label={t("desktopSettings.lock")}
              checked={desktop.locked}
              disabled={off}
              onChange={(locked) => update({ locked })}
            />
          }
        />
        <SettingRow
          label={t("desktopSettings.allScreens")}
          description={t("desktopSettings.allScreens.description")}
          disabled={off}
          control={
            <Toggle
              label={t("desktopSettings.allScreens")}
              checked={desktop.allScreens}
              disabled={off}
              onChange={(allScreens) => update({ allScreens })}
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title={t("desktopSettings.display")}>
        <SettingRow
          label={t("desktopSettings.mode")}
          description={t(`desktopSettings.mode.${desktop.displayMode}.description`)}
          disabled={off}
          control={
            <Segmented
              label={t("desktopSettings.mode")}
              value={desktop.displayMode}
              options={modes}
              onChange={(displayMode) => update({ displayMode })}
            />
          }
        />
        <SettingRow
          label={t("desktopSettings.shortcut")}
          description={
            desktopHotkeyError ? (
              <span className="setting-row__error" role="alert">
                {desktopHotkeyError}
              </span>
            ) : (
              t("desktopSettings.shortcut.description")
            )
          }
          disabled={off}
          control={<HotkeyRecorder value={desktop.hotkey} disabled={off} onChange={(hotkey) => update({ hotkey })} />}
        />
      </SettingsGroup>

      <SettingsGroup title={t("desktopSettings.weather")}>
        <SettingRow
          label={t("desktopSettings.weather.city")}
          description={t("desktopSettings.weather.city.description")}
          disabled={off}
          control={
            <CityPicker
              value={desktop.weather.place}
              disabled={off}
              onChange={(place) => update({ weather: { ...desktop.weather, place } })}
            />
          }
        />
        <SettingRow
          label={t("desktopSettings.weather.unit")}
          disabled={off}
          control={
            <Segmented
              label={t("desktopSettings.weather.unit")}
              value={desktop.weather.unit}
              options={units}
              onChange={(unit) => update({ weather: { ...desktop.weather, unit } })}
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title={t("desktopSettings.lyrics")}>
        <SettingRow
          label={t("desktopSettings.lyrics.language")}
          description={t("desktopSettings.lyrics.language.description")}
          disabled={off}
          control={
            <Select
              label={t("desktopSettings.lyrics.language")}
              value={desktop.lyrics.language}
              options={languages}
              disabled={off}
              onChange={(language) => update({ lyrics: { language } })}
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title={t("desktopSettings.windows")}>
        <SettingRow
          label={t("desktopSettings.hideIcons")}
          description={t("desktopSettings.hideIcons.description")}
          disabled={off}
          control={
            <Toggle
              label={t("desktopSettings.hideIcons")}
              checked={desktop.hideIcons}
              disabled={off}
              onChange={(hideIcons) => update({ hideIcons })}
            />
          }
        />
      </SettingsGroup>
    </>
  );
}
