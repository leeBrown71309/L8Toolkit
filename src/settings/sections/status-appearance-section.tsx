import { useI18n } from "../../i18n/i18n-context";
import type { AppearanceSettings, SettingsSnapshot, StatusAreaSettings } from "../../shared/types";
import { SectionHeader, SettingRow, SettingsGroup, Toggle } from "../components/controls";
import type { SettingsController } from "../use-settings-controller";
import { AppearanceGroups } from "./appearance-groups";

interface StatusAppearanceSectionProps {
  snapshot: SettingsSnapshot;
  controller: SettingsController;
}

/** How the status area's pill looks: its body, its edge light, its theme and material. */
export function StatusAppearanceSection({ snapshot, controller }: StatusAppearanceSectionProps) {
  const { t } = useI18n();
  const status = snapshot.settings.statusArea;
  const update = (patch: Partial<StatusAreaSettings>) =>
    controller.updateSettings((settings) => ({ ...settings, statusArea: { ...settings.statusArea, ...patch } }));
  const updateAppearance = (patch: Partial<AppearanceSettings>) =>
    update({ appearance: { ...status.appearance, ...patch } });

  return (
    <>
      <SectionHeader title={t("statusAppearance.title")} description={t("statusAppearance.description")} />

      <SettingsGroup title={t("statusAppearance.shape")}>
        <SettingRow
          label={t("statusAppearance.showShape")}
          description={t("statusAppearance.showShape.description")}
          control={
            <Toggle label={t("statusAppearance.showShape")} checked={status.showShape} onChange={(showShape) => update({ showShape })} />
          }
        />
        <SettingRow
          label={t("statusAppearance.glow")}
          description={t("statusAppearance.glow.description")}
          disabled={!status.showShape}
          control={
            <Toggle
              label={t("statusAppearance.glow")}
              checked={status.glow}
              disabled={!status.showShape}
              onChange={(glow) => update({ glow })}
            />
          }
        />
      </SettingsGroup>

      <AppearanceGroups
        appearance={status.appearance}
        systemAccentColor={snapshot.systemAccentColor}
        accentDescription={t("statusAppearance.accent.description")}
        compact={{ label: t("appearance.compact.status"), description: t("appearance.compact.status.description") }}
        onChange={updateAppearance}
      />
    </>
  );
}
