import { useI18n } from "../../i18n/i18n-context";
import type { MessageKey } from "../../i18n/messages/en";
import { backend } from "../../shared/backend";
import type { DisplaysSettings, DisplayView, SettingsSnapshot } from "../../shared/types";
import { useDisplays } from "../../widgets/displays/use-displays";
import { SectionHeader, SettingRow, SettingsGroup, Toggle } from "../components/controls";
import type { SettingsController } from "../use-settings-controller";

interface DisplaysSectionProps {
  snapshot: SettingsSnapshot;
  controller: SettingsController;
}

const CONTROL_NAMES: { key: keyof DisplayView; labelKey: MessageKey }[] = [
  { key: "brightness", labelKey: "displaysSettings.control.brightness" },
  { key: "contrast", labelKey: "displaysSettings.control.contrast" },
  { key: "volume", labelKey: "displaysSettings.control.volume" },
];

/**
 * Everything about screens that would crowd the notch: linking brightness,
 * what each screen supports, and screens set aside after a crash.
 */
export function DisplaysSection({ snapshot, controller }: DisplaysSectionProps) {
  const { t } = useI18n();
  const { displays: settings } = snapshot.settings;
  const { displays } = useDisplays(settings.enabled);
  const update = (patch: Partial<DisplaysSettings>) =>
    controller.updateSettings((current) => ({ ...current, displays: { ...current.displays, ...patch } }));

  const supports = (display: DisplayView): string => {
    const names = CONTROL_NAMES.filter(({ key }) => display[key] !== null).map(({ labelKey }) => t(labelKey));
    if (display.inputs.length > 1) names.push(t("displaysSettings.control.input"));
    return t("displaysSettings.supports", { list: names.join(", ") });
  };

  const description = (display: DisplayView): string => {
    if (display.status === "probing") return t("displays.status.probing");
    if (display.status === "blocked") return t("displaysSettings.blocked");
    if (display.status === "unsupported") {
      return t(display.internal ? "displays.status.noBrightness" : "displaysSettings.unsupported");
    }
    return supports(display);
  };

  const follow = (display: DisplayView, following: boolean) => {
    const others = settings.unlinked.filter((id) => id !== display.id);
    update({ unlinked: following ? others : [...others, display.id] });
  };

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
        <SettingsGroup title={t("displaysSettings.screens")}>
          {displays.length === 0 ? (
            <SettingRow
              label={t("displaysSettings.screens.none")}
              control={<RefreshButton />}
            />
          ) : (
            displays.map((display) => {
              const name = display.name || t(display.internal ? "displays.builtIn" : "displays.unnamed");
              const canFollow = settings.linkBrightness && display.status === "ready" && display.brightness !== null;
              return (
                <SettingRow
                  key={display.id}
                  label={name}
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
      )}
    </>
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
