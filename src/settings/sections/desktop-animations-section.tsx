import { useI18n } from "../../i18n/i18n-context";
import type { AnimationSpeed, DesktopSettings, DesktopTransition, SettingsSnapshot } from "../../shared/types";
import { SectionHeader, Segmented, SettingRow, SettingsGroup } from "../components/controls";
import type { SettingsController } from "../use-settings-controller";

interface DesktopAnimationsSectionProps {
  snapshot: SettingsSnapshot;
  controller: SettingsController;
}

/** How the desktop widgets arrive and leave. */
export function DesktopAnimationsSection({ snapshot, controller }: DesktopAnimationsSectionProps) {
  const { t } = useI18n();
  const { transition, speed } = snapshot.settings.desktop;
  const update = (patch: Partial<DesktopSettings>) =>
    controller.updateSettings((settings) => ({ ...settings, desktop: { ...settings.desktop, ...patch } }));
  const transitions: { value: DesktopTransition; label: string }[] = [
    { value: "notch", label: t("desktopAnimations.transition.notch") },
    { value: "edges", label: t("desktopAnimations.transition.edges") },
    { value: "cascade", label: t("desktopAnimations.transition.cascade") },
    { value: "fade", label: t("desktopAnimations.transition.fade") },
  ];
  const speeds: { value: AnimationSpeed; label: string }[] = [
    { value: "slow", label: t("dockAnimations.speed.slow") },
    { value: "normal", label: t("dockAnimations.speed.normal") },
    { value: "fast", label: t("dockAnimations.speed.fast") },
  ];

  return (
    <>
      <SectionHeader title={t("desktopAnimations.title")} description={t("desktopAnimations.description")} />
      <SettingsGroup title={t("desktopAnimations.group")}>
        <SettingRow
          label={t("desktopAnimations.transition")}
          description={t(`desktopAnimations.transition.${transition}.description`)}
          control={
            <Segmented
              label={t("desktopAnimations.transition")}
              value={transition}
              options={transitions}
              onChange={(next) => update({ transition: next })}
            />
          }
        />
        <SettingRow
          label={t("desktopAnimations.speed")}
          description={t("desktopAnimations.speed.description")}
          control={
            <Segmented
              label={t("desktopAnimations.speed")}
              value={speed}
              options={speeds}
              onChange={(next) => update({ speed: next })}
            />
          }
        />
      </SettingsGroup>
    </>
  );
}
