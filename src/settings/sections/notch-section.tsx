import { useI18n } from "../../i18n/i18n-context";
import type { SettingsSnapshot } from "../../shared/types";
import { SectionHeader } from "../components/controls";
import type { SettingsController } from "../use-settings-controller";
import { NotchGroups } from "./notch-groups";

interface NotchSectionProps {
  snapshot: SettingsSnapshot;
  controller: SettingsController;
}

/**
 * The notch itself: whether it stays on screen and how it is reached. Its
 * modules (Search, Music...) have their own sections below it, and how it
 * looks is in Appearance.
 */
export function NotchSection({ snapshot, controller }: NotchSectionProps) {
  const { t } = useI18n();
  return (
    <>
      <SectionHeader title={t("notchSection.title")} description={t("notchSection.description")} />
      <NotchGroups snapshot={snapshot} controller={controller} />
    </>
  );
}
