import { Moon, Sun } from "@phosphor-icons/react";
import { useEffect, useState } from "react";

import { useI18n } from "../../i18n/i18n-context";
import type { MessageKey } from "../../i18n/messages/en";
import { backend } from "../../shared/backend";
import type {
  DisplayControl,
  DisplayPreset,
  DisplaysSettings,
  DisplayView,
  EveningMode,
  ProfileValues,
  ScreenValues,
  SettingsSnapshot,
} from "../../shared/types";
import { colorPresetName } from "../../widgets/displays/color-presets";
import { Level } from "../../widgets/displays/displays-panel";
import { useDisplays } from "../../widgets/displays/use-displays";
import { SectionHeader, Select, SettingRow, SettingsGroup, TimeInput, Toggle } from "../components/controls";
import type { SettingsController } from "../use-settings-controller";

interface DisplaysSectionProps {
  snapshot: SettingsSnapshot;
  controller: SettingsController;
}

type Translate = ReturnType<typeof useI18n>["t"];
type Update = (patch: Partial<DisplaysSettings>) => void;

const CONTROL_NAMES: { key: keyof DisplayView; labelKey: MessageKey }[] = [
  { key: "brightness", labelKey: "displaysSettings.control.brightness" },
  { key: "contrast", labelKey: "displaysSettings.control.contrast" },
  { key: "volume", labelKey: "displaysSettings.control.volume" },
];
const MAX_PRESETS = 8;
/** Evening brightness offered for a screen not set yet. */
const DEFAULT_EVENING_BRIGHTNESS = 40;
/** "Keep it as it is" in a color temperature list. */
const UNCHANGED = -1;

function displayName(display: DisplayView | undefined, t: Translate): string {
  if (!display) return t("displays.unnamed");
  return display.name || t(display.internal ? "displays.builtIn" : "displays.unnamed");
}

function colorPresetLabel(value: number, t: Translate): string {
  const name = colorPresetName(value);
  if (!name) return t("displays.input.other", { code: `0x${value.toString(16).toUpperCase().padStart(2, "0")}` });
  if ("kelvin" in name) return name.kelvin;
  if ("user" in name) return t("displaysSettings.color.user", { number: String(name.user) });
  return t(name.key === "srgb" ? "displaysSettings.color.srgb" : "displaysSettings.color.native");
}

/** What the screens show now, as settings to keep. */
function currentValues(displays: DisplayView[]): ScreenValues {
  const screens: ScreenValues = {};
  for (const display of displays) {
    screens[display.id] = { brightness: display.brightness, contrast: display.contrast, colorPreset: display.colorPreset };
  }
  return screens;
}

/** "Built-in screen 80 % · DELL 40 %, 6 500 K" */
function summary(screens: ScreenValues, displays: DisplayView[], t: Translate): string {
  return Object.entries(screens)
    .map(([id, values]) => {
      const parts = [values.brightness !== null ? `${values.brightness} %` : null];
      if (values.colorPreset !== null) parts.push(colorPresetLabel(values.colorPreset, t));
      const shown = parts.filter(Boolean).join(", ");
      return shown ? `${displayName(displays.find((display) => display.id === id), t)} ${shown}` : null;
    })
    .filter(Boolean)
    .join(" · ");
}

/**
 * Everything about screens that would crowd the notch: what each screen
 * supports, color temperature, evening mode and presets.
 */
export function DisplaysSection({ snapshot, controller }: DisplaysSectionProps) {
  const { t } = useI18n();
  const { displays: settings } = snapshot.settings;
  const { displays, setValue } = useDisplays(settings.enabled);
  const update: Update = (patch) =>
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
          <EveningGroup displays={ready} evening={settings.evening} update={update} setValue={setValue} />
          <PresetsGroup displays={ready} presets={settings.presets} update={update} />
        </>
      )}
    </>
  );
}

function ScreensGroup({ displays, settings, update }: { displays: DisplayView[]; settings: DisplaysSettings; update: Update }) {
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

interface EveningGroupProps {
  displays: DisplayView[];
  evening: EveningMode;
  update: Update;
  setValue: (id: string, control: DisplayControl, value: number) => void;
}

/**
 * Evening mode reads as one sentence: "from 20:00 to 07:00 my screens look
 * like this". Each screen's evening settings are right there; "Try it"
 * shows them now, and the screens get their own settings back after.
 */
function EveningGroup({ displays, evening, update, setValue }: EveningGroupProps) {
  const { t } = useI18n();
  const [trying, setTrying] = useState(false);
  const adjustable = displays.filter((display) => display.brightness !== null || display.colorPresets.length > 1);

  useEffect(() => {
    backend
      .displaysEveningActive()
      .then(setTrying)
      .catch((error: unknown) => console.error("Cannot read the evening mode", error));
  }, []);

  const valuesOf = (display: DisplayView): ProfileValues =>
    evening.screens[display.id] ?? {
      brightness: display.brightness !== null ? DEFAULT_EVENING_BRIGHTNESS : null,
      contrast: null,
      colorPreset: null,
    };
  /** Every adjustable screen gets values, so what is shown is what applies. */
  const filled = (screens: ScreenValues = evening.screens): ScreenValues =>
    Object.fromEntries(adjustable.map((display) => [display.id, screens[display.id] ?? valuesOf(display)]));
  const setEvening = (patch: Partial<EveningMode>) => update({ evening: { ...evening, ...patch } });

  const setScreen = (display: DisplayView, patch: Partial<ProfileValues>) => {
    const next = { ...valuesOf(display), ...patch };
    setEvening({ screens: { ...filled(), [display.id]: next } });
    // While trying, a change shows at once.
    if (trying) {
      if (patch.brightness !== undefined && patch.brightness !== null) setValue(display.id, "brightness", patch.brightness);
      if (patch.colorPreset !== undefined && patch.colorPreset !== null) setValue(display.id, "colorPreset", patch.colorPreset);
    }
  };

  const tryEvening = (on: boolean) => {
    if (on) setEvening({ screens: filled() });
    setTrying(on);
    backend.displaysTryEvening(on).catch((error: unknown) => console.error("Cannot try the evening mode", error));
  };

  return (
    <SettingsGroup title={t("displaysSettings.evening")}>
      <SettingRow
        label={t("displaysSettings.evening.enable")}
        description={t("displaysSettings.evening.description")}
        control={
          <Toggle
            label={t("displaysSettings.evening.enable")}
            checked={evening.enabled}
            onChange={(enabled) => setEvening(enabled ? { enabled, screens: filled() } : { enabled })}
          />
        }
      />
      {evening.enabled && (
        <>
          <SettingRow
            label={t("displaysSettings.evening.hours")}
            control={
              <div className="setting-actions setting-actions--inline">
                <span className="setting-actions__word">{t("displaysSettings.evening.from")}</span>
                <TimeInput
                  label={t("displaysSettings.evening.from")}
                  minutes={evening.startMinutes}
                  onChange={(startMinutes) => setEvening({ startMinutes })}
                />
                <span className="setting-actions__word">{t("displaysSettings.evening.to")}</span>
                <TimeInput
                  label={t("displaysSettings.evening.to")}
                  minutes={evening.endMinutes}
                  onChange={(endMinutes) => setEvening({ endMinutes })}
                />
              </div>
            }
          />
          {adjustable.length === 0 ? (
            <SettingRow label={t("displaysSettings.screens.none")} />
          ) : (
            adjustable.map((display) => {
              const values = valuesOf(display);
              const name = displayName(display, t);
              return (
                <SettingRow
                  key={display.id}
                  label={name}
                  description={t("displaysSettings.evening.screen")}
                  control={
                    <div className="setting-actions setting-actions--inline">
                      {values.brightness !== null && (
                        <span className="evening-level">
                          <Level
                            icon={<Sun size={13} weight="bold" />}
                            label={t("displays.brightness", { name })}
                            value={values.brightness}
                            onChange={(brightness) => setScreen(display, { brightness })}
                          />
                        </span>
                      )}
                      {display.colorPresets.length > 1 && (
                        <Select<number>
                          label={t("displaysSettings.color")}
                          value={values.colorPreset ?? UNCHANGED}
                          options={[
                            { value: UNCHANGED, label: t("displaysSettings.evening.colorUnchanged") },
                            ...display.colorPresets.map((value) => ({ value, label: colorPresetLabel(value, t) })),
                          ]}
                          onChange={(value) => setScreen(display, { colorPreset: value === UNCHANGED ? null : value })}
                        />
                      )}
                    </div>
                  }
                />
              );
            })
          )}
          <SettingRow
            label={t(trying ? "displaysSettings.evening.trying" : "displaysSettings.evening.try")}
            description={t(trying ? "displaysSettings.evening.trying.description" : "displaysSettings.evening.try.description")}
            control={
              <button type="button" className="button" disabled={adjustable.length === 0} onClick={() => tryEvening(!trying)}>
                {trying ? <Sun size={15} /> : <Moon size={15} />}
                {t(trying ? "displaysSettings.evening.back" : "displaysSettings.evening.tryButton")}
              </button>
            }
          />
        </>
      )}
    </SettingsGroup>
  );
}

/**
 * Presets keep the current settings of every screen under a name. Each one
 * says what it holds, so "Apply" never surprises.
 */
function PresetsGroup({ displays, presets, update }: { displays: DisplayView[]; presets: DisplayPreset[]; update: Update }) {
  const { t } = useI18n();
  const [draftName, setDraftName] = useState("");
  const canSave = displays.length > 0;

  const create = () => {
    const name = draftName.trim();
    if (!name || !canSave || presets.length >= MAX_PRESETS) return;
    update({ presets: [...presets, { id: `preset-${Date.now().toString(36)}`, name, screens: currentValues(displays) }] });
    setDraftName("");
  };

  return (
    <SettingsGroup title={t("displaysSettings.presets")}>
      {presets.length === 0 && (
        <SettingRow label={t("displaysSettings.presets.empty")} description={t("displaysSettings.presets.emptyHint")} />
      )}
      {presets.map((preset) => (
        <SettingRow
          key={preset.id}
          label={preset.name}
          description={summary(preset.screens, displays, t)}
          control={
            <div className="setting-actions">
              <button
                type="button"
                className="button button--small"
                onClick={() => {
                  backend.displaysApplyPreset(preset.id).catch((error: unknown) => console.error("Cannot apply the preset", error));
                }}
              >
                {t("displaysSettings.presets.apply")}
              </button>
              <button
                type="button"
                className="button button--small"
                disabled={!canSave}
                title={t("displaysSettings.presets.updateHint")}
                onClick={() =>
                  update({
                    presets: presets.map((candidate) =>
                      candidate.id === preset.id ? { ...candidate, screens: currentValues(displays) } : candidate,
                    ),
                  })
                }
              >
                {t("displaysSettings.presets.update")}
              </button>
              <button
                type="button"
                className="button button--small"
                aria-label={t("displaysSettings.presets.delete", { name: preset.name })}
                title={t("displaysSettings.presets.delete", { name: preset.name })}
                onClick={() => update({ presets: presets.filter((candidate) => candidate.id !== preset.id) })}
              >
                ✕
              </button>
            </div>
          }
        />
      ))}
      {presets.length < MAX_PRESETS && (
        <SettingRow
          label={t("displaysSettings.presets.new")}
          description={canSave ? t("displaysSettings.presets.newHint") : t("displaysSettings.screens.none")}
          control={
            <form
              className="setting-actions"
              onSubmit={(event) => {
                event.preventDefault();
                create();
              }}
            >
              <input
                className="select"
                value={draftName}
                maxLength={32}
                placeholder={t("displaysSettings.presets.placeholder")}
                aria-label={t("displaysSettings.presets.new")}
                disabled={!canSave}
                onChange={(event) => setDraftName(event.target.value)}
              />
              <button type="submit" className="button button--small" disabled={!canSave || !draftName.trim()}>
                {t("displaysSettings.presets.save")}
              </button>
            </form>
          }
        />
      )}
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
