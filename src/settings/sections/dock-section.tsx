import { ArrowDown, ArrowUp, Plus, X } from "@phosphor-icons/react";
import { open } from "@tauri-apps/plugin-dialog";

import { useI18n } from "../../i18n/i18n-context";
import { describeError, isTauriRuntime } from "../../shared/backend";
import type { DockIconSize, DockMode, DockSettings, PinnedApp, SettingsSnapshot } from "../../shared/types";
import { useShellIcon } from "../../shared/use-shell-icon";
import { SectionHeader, Segmented, SettingRow, SettingsGroup, Stepper, Toggle } from "../components/controls";
import type { SettingsController } from "../use-settings-controller";

interface DockSectionProps {
  snapshot: SettingsSnapshot;
  controller: SettingsController;
}

/** "C:\\Apps\\code.exe" → "Code", the name a pinned app gets when added here. */
function nameFromPath(path: string): string {
  const file = path.split(/[\\/]/).pop() ?? path;
  const stem = file.replace(/\.exe$/i, "");
  return stem.charAt(0).toUpperCase() + stem.slice(1);
}

/** The last part of a folder's path: "Downloads" for "C:\\Users\\me\\Downloads". */
function folderNameFromPath(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

interface PinnedRowProps {
  app: PinnedApp;
  first: boolean;
  last: boolean;
  onMove: (step: -1 | 1) => void;
  onRemove: () => void;
}

function PinnedRow({ app, first, last, onMove, onRemove }: PinnedRowProps) {
  const { t } = useI18n();
  const icon = useShellIcon(app.path);
  return (
    <li className="folder-list__item pinned-app">
      <span className="pinned-app__identity">
        {icon ? <img src={icon} alt="" width={18} height={18} /> : <span className="pinned-app__placeholder" aria-hidden="true" />}
        <span className="pinned-app__name">{app.name}</span>
        <span className="folder-list__path">{app.path}</span>
      </span>
      <span className="pinned-app__actions">
        <button type="button" className="icon-button" disabled={first} aria-label={t("dockSettings.pinned.up", { name: app.name })} onClick={() => onMove(-1)}>
          <ArrowUp size={14} />
        </button>
        <button type="button" className="icon-button" disabled={last} aria-label={t("dockSettings.pinned.down", { name: app.name })} onClick={() => onMove(1)}>
          <ArrowDown size={14} />
        </button>
        <button type="button" className="icon-button" aria-label={t("dockSettings.pinned.remove", { name: app.name })} onClick={onRemove}>
          <X size={14} />
        </button>
      </span>
    </li>
  );
}

/** The dock that replaces the Windows taskbar: when it shows, and what it keeps. */
export function DockSection({ snapshot, controller }: DockSectionProps) {
  const { t } = useI18n();
  const { dock } = snapshot.settings;
  const update = (patch: Partial<DockSettings>) =>
    controller.updateSettings((settings) => ({ ...settings, dock: { ...settings.dock, ...patch } }));
  const modes: { value: DockMode; label: string }[] = [
    { value: "reserved", label: t("dockSettings.mode.reserved") },
    { value: "autoHide", label: t("dockSettings.mode.autoHide") },
  ];

  const iconSizes: { value: DockIconSize; label: string }[] = [
    { value: "small", label: t("dockSettings.iconSize.small") },
    { value: "medium", label: t("dockSettings.iconSize.medium") },
    { value: "large", label: t("dockSettings.iconSize.large") },
  ];

  const movePinned = (index: number, step: -1 | 1) => {
    const pinned = [...dock.pinned];
    const [moved] = pinned.splice(index, 1);
    const target = index + step;
    if (!moved || target < 0 || target > pinned.length) return;
    pinned.splice(target, 0, moved);
    update({ pinned });
  };

  const moveStack = (index: number, step: -1 | 1) => {
    const stacks = [...dock.stacks];
    const [moved] = stacks.splice(index, 1);
    const target = index + step;
    if (!moved || target < 0 || target > stacks.length) return;
    stacks.splice(target, 0, moved);
    update({ stacks });
  };

  const addStack = async () => {
    if (!isTauriRuntime) return;
    try {
      const picked = await open({ directory: true, multiple: false, title: t("dockSettings.stacks.pickerTitle") });
      const known = dock.stacks.some((stack) => typeof picked === "string" && stack.path.toLowerCase() === picked.toLowerCase());
      if (typeof picked === "string" && !known) update({ stacks: [...dock.stacks, { path: picked, name: folderNameFromPath(picked) }] });
    } catch (error) {
      controller.reportError(t("dockSettings.stacks.pickerFailed", { reason: describeError(error) }));
    }
  };

  const addPinned = async () => {
    if (!isTauriRuntime) return;
    try {
      const picked = await open({
        multiple: false,
        title: t("dockSettings.pinned.pickerTitle"),
        filters: [{ name: t("dockSettings.pinned.pickerFilter"), extensions: ["exe"] }],
      });
      const known = dock.pinned.some((app) => typeof picked === "string" && app.path.toLowerCase() === picked.toLowerCase());
      if (typeof picked === "string" && !known) update({ pinned: [...dock.pinned, { path: picked, name: nameFromPath(picked) }] });
    } catch (error) {
      controller.reportError(t("dockSettings.pinned.pickerFailed", { reason: describeError(error) }));
    }
  };

  return (
    <>
      <SectionHeader title={t("dockSettings.title")} description={t("dockSettings.description")} />

      <SettingsGroup title={t("dockSettings.taskbar")}>
        <SettingRow
          label={t("dockSettings.enable")}
          description={t("dockSettings.enable.description")}
          control={<Toggle label={t("dockSettings.enable")} checked={dock.enabled} onChange={(enabled) => update({ enabled })} />}
        />
        <SettingRow
          label={t("dockSettings.allScreens")}
          description={t("dockSettings.allScreens.description")}
          disabled={!dock.enabled}
          control={
            <Toggle
              label={t("dockSettings.allScreens")}
              checked={dock.allScreens}
              onChange={(allScreens) => update({ allScreens })}
            />
          }
        />
        <SettingRow
          label={t("dockSettings.mode")}
          description={
            dock.mode === "autoHide" ? t("dockSettings.mode.autoHide.description") : t("dockSettings.mode.reserved.description")
          }
          disabled={!dock.enabled}
          control={<Segmented label={t("dockSettings.mode")} value={dock.mode} options={modes} onChange={(mode) => update({ mode })} />}
        />
        <SettingRow
          label={t("dockSettings.wheelVolume")}
          description={t("dockSettings.wheelVolume.description")}
          control={
            <Toggle
              label={t("dockSettings.wheelVolume")}
              checked={dock.wheelVolume}
              onChange={(wheelVolume) => update({ wheelVolume })}
            />
          }
        />
        <SettingRow
          label={t("dockSettings.volumePercent")}
          description={t("dockSettings.volumePercent.description")}
          disabled={!dock.wheelVolume}
          control={
            <Toggle
              label={t("dockSettings.volumePercent")}
              checked={dock.volumePercent}
              disabled={!dock.wheelVolume}
              onChange={(volumePercent) => update({ volumePercent })}
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title={t("dockSettings.start")}>
        <SettingRow
          label={t("dockSettings.startMenu")}
          description={t("dockSettings.startMenu.description")}
          control={
            <Segmented
              label={t("dockSettings.startMenu")}
              value={dock.startMenu}
              options={[
                { value: "l8", label: t("dockSettings.startMenu.l8") },
                { value: "windows", label: t("dockSettings.startMenu.windows") },
              ]}
              onChange={(startMenu) => update({ startMenu })}
            />
          }
        />
        <SettingRow
          label={t("dockSettings.startWindowsKey")}
          description={t("dockSettings.startWindowsKey.description")}
          disabled={dock.startMenu !== "l8"}
          control={
            <Toggle
              label={t("dockSettings.startWindowsKey")}
              checked={dock.startWindowsKey}
              disabled={dock.startMenu !== "l8"}
              onChange={(startWindowsKey) => update({ startWindowsKey })}
            />
          }
        />
        <SettingRow
          label={t("dockSettings.startPhone")}
          description={t("dockSettings.startPhone.description")}
          disabled={dock.startMenu !== "l8"}
          control={
            <Toggle
              label={t("dockSettings.startPhone")}
              checked={dock.startShowPhone}
              disabled={dock.startMenu !== "l8"}
              onChange={(startShowPhone) => update({ startShowPhone })}
            />
          }
        />
        <SettingRow
          label={t("dockSettings.startBackdrop")}
          description={t("dockSettings.startBackdrop.description")}
          disabled={dock.startMenu !== "l8"}
          control={
            <Toggle
              label={t("dockSettings.startBackdrop")}
              checked={dock.startBackdrop}
              disabled={dock.startMenu !== "l8"}
              onChange={(startBackdrop) => update({ startBackdrop })}
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title={t("dockSettings.buttons")}>
        <SettingRow
          label={t("dockSettings.desktops")}
          description={t("dockSettings.desktops.description")}
          control={
            <Toggle label={t("dockSettings.desktops")} checked={dock.showDesktops} onChange={(showDesktops) => update({ showDesktops })} />
          }
        />
        <SettingRow
          label={t("dockSettings.settingsButton")}
          description={t("dockSettings.settingsButton.description")}
          control={
            <Toggle
              label={t("dockSettings.settingsButton")}
              checked={dock.showSettingsButton}
              onChange={(showSettingsButton) => update({ showSettingsButton })}
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title={t("dockSettings.apps")}>
        <SettingRow
          label={t("dockSettings.iconSize")}
          description={t("dockSettings.iconSize.description")}
          control={
            <Segmented
              label={t("dockSettings.iconSize")}
              value={dock.iconSize}
              options={iconSizes}
              onChange={(iconSize) => update({ iconSize })}
            />
          }
        />
        <SettingRow
          label={t("dockSettings.badges")}
          description={t("dockSettings.badges.description")}
          control={
            <Toggle label={t("dockSettings.badges")} checked={dock.showBadges} onChange={(showBadges) => update({ showBadges })} />
          }
        />
        <SettingRow
          label={t("dockSettings.running")}
          description={t("dockSettings.running.description")}
          control={
            <Toggle
              label={t("dockSettings.running")}
              checked={dock.showRunningIndicators}
              onChange={(showRunningIndicators) => update({ showRunningIndicators })}
            />
          }
        />
        <SettingRow
          label={t("dockSettings.indicator")}
          description={t("dockSettings.indicator.description")}
          disabled={!dock.showRunningIndicators}
          control={
            <Segmented
              label={t("dockSettings.indicator")}
              value={dock.runningIndicator}
              options={[
                { value: "dots", label: t("dockSettings.indicator.dots") },
                { value: "dashes", label: t("dockSettings.indicator.dashes") },
                { value: "line", label: t("dockSettings.indicator.line") },
              ]}
              onChange={(runningIndicator) => update({ runningIndicator })}
            />
          }
        />
        <SettingRow
          label={t("dockSettings.groupSize")}
          description={t("dockSettings.groupSize.description")}
          control={
            <Stepper
              label={t("dockSettings.groupSize")}
              value={dock.groupSize}
              min={2}
              max={10}
              decreaseLabel={t("timerSettings.decrease")}
              increaseLabel={t("timerSettings.increase")}
              onChange={(groupSize) => update({ groupSize })}
            />
          }
        />
        <SettingRow label={t("dockSettings.pinned")} description={t("dockSettings.pinned.description")}>
          <ul className="folder-list">
            {dock.pinned.map((app, index) => (
              <PinnedRow
                key={app.path}
                app={app}
                first={index === 0}
                last={index === dock.pinned.length - 1}
                onMove={(step) => movePinned(index, step)}
                onRemove={() => update({ pinned: dock.pinned.filter((pinned) => pinned.path !== app.path) })}
              />
            ))}
          </ul>
          <button type="button" className="button" onClick={() => void addPinned()}>
            <Plus size={16} />
            {t("dockSettings.pinned.add")}
          </button>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("dockSettings.stacks")}>
        <SettingRow label={t("dockSettings.stacks.label")} description={t("dockSettings.stacks.description")}>
          <ul className="folder-list">
            {dock.stacks.map((stack, index) => (
              <PinnedRow
                key={stack.path}
                app={stack}
                first={index === 0}
                last={index === dock.stacks.length - 1}
                onMove={(step) => moveStack(index, step)}
                onRemove={() => update({ stacks: dock.stacks.filter((current) => current.path !== stack.path) })}
              />
            ))}
          </ul>
          <button type="button" className="button" onClick={() => void addStack()}>
            <Plus size={16} />
            {t("dockSettings.stacks.add")}
          </button>
        </SettingRow>
      </SettingsGroup>
    </>
  );
}
