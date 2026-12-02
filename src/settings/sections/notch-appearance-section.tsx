import { useI18n } from "../../i18n/i18n-context";
import type { AppearanceSettings, SettingsSnapshot } from "../../shared/types";
import { SectionHeader } from "../components/controls";
import type { SettingsController } from "../use-settings-controller";
import { AppearanceGroups } from "./appearance-groups";

interface NotchAppearanceSectionProps {
  snapshot: SettingsSnapshot;
  controller: SettingsController;
}

/** How the notch looks: theme, material and accent (Settings follows its accent too). */
export function NotchAppearanceSection({ snapshot, controller }: NotchAppearanceSectionProps) {
  const { t } = useI18n();
  const update = (patch: Partial<AppearanceSettings>) =>
    controller.updateSettings((settings) => ({ ...settings, appearance: { ...settings.appearance, ...patch } }));

  return (
    <>
      <SectionHeader title={t("notchAppearance.title")} description={t("notchAppearance.description")} />
      <AppearanceGroups
        appearance={snapshot.settings.appearance}
        systemAccentColor={snapshot.systemAccentColor}
        accentDescription={t("appearance.accent.description")}
        compact={{ label: t("appearance.compact.notch"), description: t("appearance.compact.notch.description") }}
        onChange={update}
      />
    </>
  );
}
