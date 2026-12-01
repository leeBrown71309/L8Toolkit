import {
  AppWindow,
  ArrowClockwise,
  Browsers,
  Check,
  Cpu,
  Desktop,
  FolderSimple,
  GearSix,
  HardDrives,
  type Icon,
  Lightning,
  ListChecks,
  MagnifyingGlass,
  Moon,
  Plus,
  Power,
  Pulse,
  Rocket,
  ShieldCheck,
  SignOut,
  SquaresFour,
  Terminal,
  TreeStructure,
  WifiHigh,
} from "@phosphor-icons/react";

import { useI18n } from "../../../i18n/i18n-context";
import type { MessageKey } from "../../../i18n/messages/en";
import { backend } from "../../../shared/backend";
import type { DesktopView, StartAction } from "../../../shared/types";
import { MenuGlyph, MenuItem, MenuShell } from "./dock-menu";

interface StartEntry {
  action: StartAction;
  labelKey: MessageKey;
  icon: Icon;
}

/** Windows' Win+X links, in its order and groups. */
const START_GROUPS: StartEntry[][] = [
  [
    { action: "installedApps", labelKey: "dockStart.installedApps", icon: AppWindow },
    { action: "mobilityCenter", labelKey: "dockStart.mobilityCenter", icon: Lightning },
    { action: "powerOptions", labelKey: "dockStart.powerOptions", icon: Power },
    { action: "eventViewer", labelKey: "dockStart.eventViewer", icon: Pulse },
    { action: "system", labelKey: "dockStart.system", icon: Cpu },
    { action: "deviceManager", labelKey: "dockStart.deviceManager", icon: TreeStructure },
    { action: "networkConnections", labelKey: "dockStart.networkConnections", icon: WifiHigh },
    { action: "diskManagement", labelKey: "dockStart.diskManagement", icon: HardDrives },
    { action: "computerManagement", labelKey: "dockStart.computerManagement", icon: ListChecks },
    { action: "terminal", labelKey: "dockStart.terminal", icon: Terminal },
    { action: "terminalAdmin", labelKey: "dockStart.terminalAdmin", icon: ShieldCheck },
  ],
  [
    { action: "taskManager", labelKey: "dockStart.taskManager", icon: Browsers },
    { action: "settings", labelKey: "dockStart.settings", icon: GearSix },
    { action: "fileExplorer", labelKey: "dockStart.fileExplorer", icon: FolderSimple },
    { action: "search", labelKey: "dockStart.search", icon: MagnifyingGlass },
    { action: "run", labelKey: "dockStart.run", icon: Rocket },
  ],
];

const POWER_ENTRIES: StartEntry[] = [
  { action: "sleep", labelKey: "dockStart.sleep", icon: Moon },
  { action: "signOut", labelKey: "dockStart.signOut", icon: SignOut },
  { action: "restart", labelKey: "dockStart.restart", icon: ArrowClockwise },
  { action: "shutDown", labelKey: "dockStart.shutDown", icon: Power },
];

interface SystemMenuProps {
  shown: boolean;
  onClose: (restoreFocus: boolean) => void;
}

/** The Start button's right-click menu: Windows' Win+X links, above our button. */
export function StartMenu({ shown, onClose }: SystemMenuProps) {
  const { t } = useI18n();
  const run = (action: StartAction) => {
    backend.dockStartAction(action).catch((error: unknown) => console.error("Cannot run the link", error));
  };
  const item = ({ action, labelKey, icon }: StartEntry) => (
    <MenuItem key={action} icon={<MenuGlyph glyph={icon} />} label={t(labelKey)} onSelect={() => run(action)} />
  );

  return (
    <MenuShell label={t("dockStart.label")} shown={shown} onClose={onClose}>
      {START_GROUPS.map((group, index) => (
        <section key={index} className="menu-section">
          {index > 0 && <div className="menu-divider" role="separator" />}
          {group.map(item)}
        </section>
      ))}
      <div className="menu-divider" role="separator" />
      <section className="menu-section" aria-label={t("dockStart.power")}>
        <div className="menu-section__label">{t("dockStart.power")}</div>
        {POWER_ENTRIES.map(item)}
      </section>
      <div className="menu-divider" role="separator" />
      {item({ action: "desktop", labelKey: "dockStart.desktop", icon: Desktop })}
    </MenuShell>
  );
}

/** The desktops button's menu: the virtual desktops, a new one, Task View. */
export function DesktopsMenu({ desktops, shown, onClose }: SystemMenuProps & { desktops: DesktopView[] }) {
  const { t } = useI18n();
  const failed = (error: unknown) => console.error("Cannot reach the desktops", error);
  return (
    <MenuShell label={t("dockDesktops.label")} shown={shown} onClose={onClose}>
      <section className="menu-section" aria-label={t("dockDesktops.label")}>
        <div className="menu-section__label">{t("dockDesktops.label")}</div>
        {desktops.map((desktop, index) => (
          <MenuItem
            key={index}
            icon={<MenuGlyph glyph={desktop.current ? Check : undefined} />}
            label={desktop.name ?? t("dockDesktops.default", { number: String(index + 1) })}
            checked={desktop.current}
            onSelect={() => backend.dockSwitchDesktop(index).catch(failed)}
          />
        ))}
      </section>
      <div className="menu-divider" role="separator" />
      <MenuItem icon={<MenuGlyph glyph={Plus} />} label={t("dockDesktops.new")} onSelect={() => backend.dockNewDesktop().catch(failed)} />
      <MenuItem
        icon={<MenuGlyph glyph={SquaresFour} />}
        label={t("dockDesktops.taskView")}
        onSelect={() => backend.dockTaskView().catch(failed)}
      />
    </MenuShell>
  );
}
