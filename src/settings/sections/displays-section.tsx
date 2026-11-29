import { useState } from "react";

import { useI18n } from "../../i18n/i18n-context";
import type { MessageKey } from "../../i18n/messages/en";
import { backend } from "../../shared/backend";
import type { DisplayProfile, DisplaysSettings, DisplayView, ProfileValues, SettingsSnapshot } from "../../shared/types";
import { colorPresetName } from "../../widgets/displays/color-presets";
import { useDisplays } from "../../widgets/displays/use-displays";
import { SectionHeader, Select, SettingRow, SettingsGroup, TimeInput, Toggle } from "../components/controls";
import type { SettingsController } from "../use-settings-controller";

interface DisplaysSectionProps {
  snapshot: SettingsSnapshot;
  controller: SettingsController;
}

type Translate = ReturnType<typeof useI18n>["t"];

const CONTROL_NAMES: { key: keyof DisplayView; labelKey: MessageKey }[] = [
  { key: "brightness", labelKey: "displaysSettings.control.brightness" },
  { key: "contrast", labelKey: "displaysSettings.control.contrast" },
  { key: "volume", labelKey: "displaysSettings.control.volume" },
];
const BUILT_IN_PROFILES: Record<string, MessageKey> = {
  day: "displaysSettings.profile.day",
  evening: "displaysSettings.profile.evening",
};
const MAX_PROFILES = 8;

function displayName(display: DisplayView, t: Translate): string {
  return display.name || t(display.internal ? "displays.builtIn" : "displays.unnamed");
}

export function profileName(profile: DisplayProfile, t: Translate): string {
  const builtIn = BUILT_IN_PROFILES[profile.id];
  return profile.name || (builtIn ? t(builtIn) : profile.id);
}

function colorPresetLabel(value: number, t: Translate): string {
  const name = colorPresetName(value);
  if (!name) return t("displays.input.other", { code: `0x${value.toString(16).toUpperCase().padStart(2, "0")}` });
  if ("kelvin" in name) return name.kelvin;
  if ("user" in name) return t("displaysSettings.color.user", { number: String(name.user) });
  return t(name.key === "srgb" ? "displaysSettings.color.srgb" : "displaysSettings.color.native");
}

/**
 * Everything about screens that would crowd the notch: what each screen
 * supports, color temperature, profiles and the evening/morning schedule.
 */
export function DisplaysSection({ snapshot, controller }: DisplaysSectionProps) {
  const { t } = useI18n();
  const { displays: settings } = snapshot.settings;
  const { displays, setValue } = useDisplays(settings.enabled);
  const update = (patch: Partial<DisplaysSettings>) =>
    controller.updateSettings((current) => ({ ...current, displays: { ...current.displays, ...patch } }));
  const ready = displays.filter((display) => display.status === "ready");

  return (
    <>
      <SectionHeader title={t("displaysSettings.title")} description={t("displaysSettings.description")} />

      <SettingsGroup title={t("displaysSettings.widget")}>
        <SettingRow
          label={t("displaysSettings.enable")}
          description={t("displaysSettings.enable.description")}
          control={<Toggle label={t("displaysSettings.enable")} checked={settings.enabled} onChange={(enabled) => update({ enabled })} />}
        />
        <SettingRow
          label={t("displaysSettings.link")}
          description={t("displaysSettings.link.description")}
          disabled={!settings.enabled}
          control={
            <Toggle
              label={t("displaysSettings.link")}
              checked={settings.linkBrightness}
              disabled={!settings.enabled}
              onChange={(linkBrightness) => update({ linkBrightness })}
            />
          }
        />
      </SettingsGroup>

      {settings.enabled && (
        <>
          <ScreensGroup displays={displays} settings={settings} update={update} />
          {ready.some((display) => display.colorPresets.length > 1) && (
            <SettingsGroup title={t("displaysSettings.color")}>
              {ready
                .filter((display) => display.colorPresets.length > 1)
                .map((display) => (
                  <SettingRow
                    key={display.id}
                    label={displayName(display, t)}
                    description={t("displaysSettings.color.description")}
                    control={
                      <Select<number>
                        label={t("displaysSettings.color")}
                        value={display.colorPreset ?? display.colorPresets[0] ?? 0}
                        options={display.colorPresets.map((value) => ({ value, label: colorPresetLabel(value, t) }))}
                        onChange={(value) => setValue(display.id, "colorPreset", value)}
                      />
                    }
                  />
                ))}
            </SettingsGroup>
          )}
          <ProfilesGroup displays={ready} settings={settings} update={update} />
          <ScheduleGroup settings={settings} update={update} />
        </>
      )}
    </>
  );
}

interface GroupProps {
  settings: DisplaysSettings;
  update: (patch: Partial<DisplaysSettings>) => void;
}

function ScreensGroup({ displays, settings, update }: GroupProps & { displays: DisplayView[] }) {
  const { t } = useI18n();

  const description = (display: DisplayView): string => {
    if (display.status === "probing") return t("displays.status.probing");
    if (display.status === "blocked") return t("displaysSettings.blocked");
    if (display.status === "unsupported") {
      return t(display.internal ? "displays.status.noBrightness" : "displaysSettings.unsupported");
    }
    const names = CONTROL_NAMES.filter(({ key }) => display[key] !== null).map(({ labelKey }) => t(labelKey));
    if (display.inputs.length > 1) names.push(t("displaysSettings.control.input"));
    if (display.colorPresets.length > 1) names.push(t("displaysSettings.control.color"));
    return t("displaysSettings.supports", { list: names.join(", ") });
  };

  const follow = (display: DisplayView, following: boolean) => {
    const others = settings.unlinked.filter((id) => id !== display.id);
    update({ unlinked: following ? others : [...others, display.id] });
  };

  return (
    <SettingsGroup title={t("displaysSettings.screens")}>
      {displays.length === 0 ? (
        <SettingRow label={t("displaysSettings.screens.none")} control={<RefreshButton />} />
      ) : (
        displays.map((display) => {
          const canFollow = settings.linkBrightness && display.status === "ready" && display.brightness !== null;
          return (
            <SettingRow
              key={display.id}
              label={displayName(display, t)}
              description={description(display)}
              control={
                display.status === "blocked" ? (
                  <button
                    type="button"
                    className="button"
                    onClick={() => {
                      backend.displaysRetry(display.id).catch((error: unknown) => console.error("Cannot retry the display", error));
                    }}
                  >
                    {t("displaysSettings.retry")}
                  </button>
                ) : canFollow ? (
                  <Toggle
                    label={t("displaysSettings.follow")}
                    checked={!settings.unlinked.includes(display.id)}
                    onChange={(following) => follow(display, following)}
                  />
                ) : undefined
              }
            />
          );
        })
      )}
      {displays.length > 0 && <SettingRow label={t("displaysSettings.screens.refreshHint")} control={<RefreshButton />} />}
    </SettingsGroup>
  );
}

/**
 * Profiles keep the brightness, contrast and color preset of every screen;
 * "Save current settings" fills one in, "Apply" puts it back.
 */
function ProfilesGroup({ displays, settings, update }: GroupProps & { displays: DisplayView[] }) {
  const { t } = useI18n();
  const [draftName, setDraftName] = useState("");

  const capture = (profile: DisplayProfile) => {
    const screens: Record<string, ProfileValues> = {};
    for (const display of displays) {
      screens[display.id] = { brightness: display.brightness, contrast: display.contrast, colorPreset: display.colorPreset };
    }
    update({ profiles: settings.profiles.map((candidate) => (candidate.id === profile.id ? { ...candidate, screens } : candidate)) });
  };

  const add = () => {
    const name = draftName.trim();
    if (!name || settings.profiles.length >= MAX_PROFILES) return;
    update({ profiles: [...settings.profiles, { id: `custom-${Date.now().toString(36)}`, name, screens: {} }] });
    setDraftName("");
  };

  return (
    <SettingsGroup title={t("displaysSettings.profiles")}>
      {settings.profiles.map((profile) => {
        const saved = Object.keys(profile.screens).length;
        const custom = !(profile.id in BUILT_IN_PROFILES);
        return (
          <SettingRow
            key={profile.id}
            label={profileName(profile, t)}
            description={saved > 0 ? t("displaysSettings.profile.saved", { count: String(saved) }) : t("displaysSettings.profile.empty")}
            control={
              <div className="setting-actions">
                <button
                  type="button"
                  className="button button--small"
                  disabled={saved === 0}
                  onClick={() => {
                    backend.displaysApplyProfile(profile.id).catch((error: unknown) => console.error("Cannot apply the profile", error));
                  }}
                >
                  {t("displaysSettings.profile.apply")}
                </button>
                <button type="button" className="button button--small" disabled={displays.length === 0} onClick={() => capture(profile)}>
                  {t("displaysSettings.profile.capture")}
                </button>
                {custom && (
                  <button
                    type="button"
                    className="button button--small"
                    aria-label={t("displaysSettings.profile.delete", { name: profileName(profile, t) })}
                    onClick={() => update({ profiles: settings.profiles.filter((candidate) => candidate.id !== profile.id) })}
                  >
                    ✕
                  </button>
                )}
              </div>
            }
          />
        );
      })}
      {settings.profiles.length < MAX_PROFILES && (
        <SettingRow
          label={t("displaysSettings.profile.new")}
          control={
            <form
              className="setting-actions"
              onSubmit={(event) => {
                event.preventDefault();
                add();
              }}
            >
              <input
                className="select"
                value={draftName}
                maxLength={32}
                placeholder={t("displaysSettings.profile.placeholder")}
                aria-label={t("displaysSettings.profile.new")}
                onChange={(event) => setDraftName(event.target.value)}
              />
              <button type="submit" className="button button--small" disabled={!draftName.trim()}>
                {t("displaysSettings.profile.add")}
              </button>
            </form>
          }
        />
      )}
    </SettingsGroup>
  );
}

/** The evening profile from its time until the morning one, and back. */
function ScheduleGroup({ settings, update }: GroupProps) {
  const { t } = useI18n();
  const { schedule } = settings;
  const setSchedule = (patch: Partial<DisplaysSettings["schedule"]>) => update({ schedule: { ...schedule, ...patch } });
  const profiles = settings.profiles.map((profile) => ({ value: profile.id, label: profileName(profile, t) }));
  const off = !schedule.enabled;

  return (
    <SettingsGroup title={t("displaysSettings.schedule")}>
      <SettingRow
        label={t("displaysSettings.schedule.enable")}
        description={t("displaysSettings.schedule.description")}
        control={
          <Toggle label={t("displaysSettings.schedule.enable")} checked={schedule.enabled} onChange={(enabled) => setSchedule({ enabled })} />
        }
      />
      <SettingRow
        label={t("displaysSettings.schedule.evening")}
        disabled={off}
        control={
          <div className="setting-actions">
            <TimeInput
              label={t("displaysSettings.schedule.evening")}
              minutes={schedule.eveningMinutes}
              disabled={off}
              onChange={(eveningMinutes) => setSchedule({ eveningMinutes })}
            />
            <Select
              label={t("displaysSettings.schedule.profile")}
              value={schedule.eveningProfile}
              options={profiles}
              disabled={off}
              onChange={(eveningProfile) => setSchedule({ eveningProfile })}
            />
          </div>
        }
      />
      <SettingRow
        label={t("displaysSettings.schedule.morning")}
        disabled={off}
        control={
          <div className="setting-actions">
            <TimeInput
              label={t("displaysSettings.schedule.morning")}
              minutes={schedule.morningMinutes}
              disabled={off}
              onChange={(morningMinutes) => setSchedule({ morningMinutes })}
            />
            <Select
              label={t("displaysSettings.schedule.profile")}
              value={schedule.morningProfile}
              options={profiles}
              disabled={off}
              onChange={(morningProfile) => setSchedule({ morningProfile })}
            />
          </div>
        }
      />
    </SettingsGroup>
  );
}

function RefreshButton() {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className="button"
      onClick={() => {
        backend.displaysRefresh().catch((error: unknown) => console.error("Cannot refresh the displays", error));
      }}
    >
      {t("displaysSettings.screens.refresh")}
    </button>
  );
}
