import { useI18n } from "../../i18n/i18n-context";
import type { AppearanceSettings, SettingsSnapshot } from "../../shared/types";
import { SectionHeader } from "../components/controls";
import type { SettingsController } from "../use-settings-controller";
import { AppearanceGroups } from "./appearance-groups";

interface DockAppearanceSectionProps {
  snapshot: SettingsSnapshot;
  controller: SettingsController;
}

/** The dock's own theme, material and accent, independent from the notch's. */
export function DockAppearanceSection({ snapshot, controller }: DockAppearanceSectionProps) {
  const { t } = useI18n();
  const update = (patch: Partial<AppearanceSettings>) =>
    controller.updateSettings((settings) => ({
      ...settings,
      dock: { ...settings.dock, appearance: { ...settings.dock.appearance, ...patch } },
    }));

  return (
    <>
      <SectionHeader title={t("dockAppearance.title")} description={t("dockAppearance.description")} />
      <AppearanceGroups
        appearance={snapshot.settings.dock.appearance}
        systemAccentColor={snapshot.systemAccentColor}
        accentDescription={t("dockAppearance.accent.description")}
        onChange={update}
      />
    </>
  );
}
