import { useI18n } from "../../i18n/i18n-context";
import type { AppearanceSettings, SettingsSnapshot } from "../../shared/types";
import { SectionHeader } from "../components/controls";
import type { SettingsController } from "../use-settings-controller";
import { AppearanceGroups } from "./appearance-groups";

interface DesktopAppearanceSectionProps {
  snapshot: SettingsSnapshot;
  controller: SettingsController;
}

/** The desktop widgets' own theme, material and accent. */
export function DesktopAppearanceSection({ snapshot, controller }: DesktopAppearanceSectionProps) {
  const { t } = useI18n();
  const update = (patch: Partial<AppearanceSettings>) =>
    controller.updateSettings((settings) => ({
      ...settings,
      desktop: { ...settings.desktop, appearance: { ...settings.desktop.appearance, ...patch } },
    }));

  return (
    <>
      <SectionHeader title={t("desktopAppearance.title")} description={t("desktopAppearance.description")} />
      <AppearanceGroups
        appearance={snapshot.settings.desktop.appearance}
        systemAccentColor={snapshot.systemAccentColor}
        accentDescription={t("desktopAppearance.accent.description")}
        onChange={update}
      />
    </>
  );
}
