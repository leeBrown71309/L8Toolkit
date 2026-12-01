import { useI18n } from "../../i18n/i18n-context";
import type { AnimationSpeed, DockAnimation, DockMagnification, SettingsSnapshot } from "../../shared/types";
import { SectionHeader, Segmented, Select, SettingRow, SettingsGroup, Toggle } from "../components/controls";
import type { SettingsController } from "../use-settings-controller";

interface DockAnimationsSectionProps {
  snapshot: SettingsSnapshot;
  controller: SettingsController;
}

/** Same bounds as DOCK_MIN_HIDE_DELAY_MS / DOCK_MAX_HIDE_DELAY_MS in settings.rs. */
const HIDE_DELAYS_MS = [200, 500, 1000, 2000, 3000];

/** How the dock moves: hover, coming in and going away. */
export function DockAnimationsSection({ snapshot, controller }: DockAnimationsSectionProps) {
  const { t } = useI18n();
  const { animation, mode } = snapshot.settings.dock;
  const update = (patch: Partial<DockAnimation>) =>
    controller.updateSettings((settings) => ({
      ...settings,
      dock: { ...settings.dock, animation: { ...settings.dock.animation, ...patch } },
    }));
  const seconds = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
  const magnifications: { value: DockMagnification; label: string }[] = [
    { value: "off", label: t("dockAnimations.magnification.off") },
    { value: "subtle", label: t("dockAnimations.magnification.subtle") },
    { value: "medium", label: t("dockAnimations.magnification.medium") },
    { value: "strong", label: t("dockAnimations.magnification.strong") },
  ];
  const speeds: { value: AnimationSpeed; label: string }[] = [
    { value: "slow", label: t("dockAnimations.speed.slow") },
    { value: "normal", label: t("dockAnimations.speed.normal") },
    { value: "fast", label: t("dockAnimations.speed.fast") },
  ];

  return (
    <>
      <SectionHeader title={t("dockAnimations.title")} description={t("dockAnimations.description")} />

      <SettingsGroup title={t("dockAnimations.hover")}>
        <SettingRow
          label={t("dockAnimations.magnification")}
          description={t("dockAnimations.magnification.description")}
          control={
            <Segmented
              label={t("dockAnimations.magnification")}
              value={animation.magnification}
              options={magnifications}
              onChange={(magnification) => update({ magnification })}
            />
          }
        />
        <SettingRow
          label={t("dockAnimations.wave")}
          description={t("dockAnimations.wave.description")}
          disabled={animation.magnification === "off"}
          control={
            <Toggle
              label={t("dockAnimations.wave")}
              checked={animation.wave}
              disabled={animation.magnification === "off"}
              onChange={(wave) => update({ wave })}
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title={t("dockAnimations.motion")}>
        <SettingRow
          label={t("dockAnimations.speed")}
          description={t("dockAnimations.speed.description")}
          control={
            <Segmented label={t("dockAnimations.speed")} value={animation.speed} options={speeds} onChange={(speed) => update({ speed })} />
          }
        />
        <SettingRow
          label={t("dockAnimations.bounce")}
          description={t("dockAnimations.bounce.description")}
          control={<Toggle label={t("dockAnimations.bounce")} checked={animation.bounce} onChange={(bounce) => update({ bounce })} />}
        />
        <SettingRow
          label={t("dockAnimations.hideDelay")}
          description={t("dockAnimations.hideDelay.description")}
          disabled={mode !== "autoHide"}
          control={
            <Select
              label={t("dockAnimations.hideDelay")}
              value={animation.hideDelayMs}
              disabled={mode !== "autoHide"}
              options={HIDE_DELAYS_MS.map((delay) => ({ value: delay, label: `${seconds.format(delay / 1000)} s` }))}
              onChange={(hideDelayMs) => update({ hideDelayMs })}
            />
          }
        />
      </SettingsGroup>
    </>
  );
}
