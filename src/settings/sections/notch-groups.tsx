import { useI18n } from "../../i18n/i18n-context";
import type { NotchIdleDisplay, NotchSettings, SettingsSnapshot } from "../../shared/types";
import { Segmented, SettingRow, SettingsGroup, Toggle } from "../components/controls";
import type { SettingsController } from "../use-settings-controller";

interface NotchGroupsProps {
  snapshot: SettingsSnapshot;
  controller: SettingsController;
}

/**
 * How the notch is shown and reached, whatever widget it holds: it concerns
 * the notch itself, not one of its modules.
 */
export function NotchGroups({ snapshot, controller }: NotchGroupsProps) {
  const { t } = useI18n();
  const { notch } = snapshot.settings;
  const hidden = notch.idleDisplay === "hidden";
  const update = (patch: Partial<NotchSettings>) =>
    controller.updateSettings((settings) => ({ ...settings, notch: { ...settings.notch, ...patch } }));
  const displays: { value: NotchIdleDisplay; label: string }[] = [
    { value: "visible", label: t("notchSettings.idle.visible") },
    { value: "hidden", label: t("notchSettings.idle.hidden") },
  ];

  return (
    <SettingsGroup title={t("notchSettings.title")}>
      <SettingRow
        label={t("notchSettings.idle")}
        description={hidden ? t("notchSettings.idle.hidden.description") : t("notchSettings.idle.visible.description")}
        control={
          <Segmented
            label={t("notchSettings.idle")}
            value={notch.idleDisplay}
            options={displays}
            onChange={(idleDisplay) => update({ idleDisplay })}
          />
        }
      />
      <SettingRow
        label={t("notchSettings.hover")}
        description={t("notchSettings.hover.description")}
        control={
          <Toggle
            label={t("notchSettings.hover")}
            checked={notch.hoverToOpen}
            onChange={(hoverToOpen) => update({ hoverToOpen })}
          />
        }
      />
      <SettingRow
        label={t("notchSettings.topEdge")}
        description={hidden ? t("notchSettings.topEdge.description") : t("notchSettings.topEdge.visibleHint")}
        disabled={!hidden}
        control={
          <Toggle
            label={t("notchSettings.topEdge")}
            checked={notch.openFromTopEdge}
            disabled={!hidden}
            onChange={(openFromTopEdge) => update({ openFromTopEdge })}
          />
        }
      />
      <SettingRow
        label={t("notchSettings.brightness")}
        description={t("notchSettings.brightness.description")}
        control={
          <Toggle
            label={t("notchSettings.brightness")}
            checked={notch.brightnessBar}
            onChange={(brightnessBar) => update({ brightnessBar })}
          />
        }
      />
    </SettingsGroup>
  );
}
