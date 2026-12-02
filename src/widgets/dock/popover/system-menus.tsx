import type { CSSProperties } from "react";

import {
  AppWindow,
  ArrowClockwise,
  Browsers,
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
  X,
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

/**
 * The desktops button's menu: one small screen per virtual desktop (the
 * current one lit in the accent), a tile to add one, and Task View. Arrows
 * move between the tiles, Enter switches.
 */
export function DesktopsMenu({ desktops, shown, onClose }: SystemMenuProps & { desktops: DesktopView[] }) {
  const { t } = useI18n();
  const failed = (error: unknown) => console.error("Cannot reach the desktops", error);
  const tileStyle = (position: number) => ({ "--desk-i": position }) as CSSProperties;
  const canClose = desktops.length > 1;
  return (
    <MenuShell label={t("dockDesktops.label")} shown={shown} onClose={onClose} className="menu--desktops" grid>
      <div className="desk-head">
        <span className="desk-head__title">{t("dockDesktops.label")}</span>
        <button
          type="button"
          className="desk-head__action"
          role="menuitem"
          data-menu-item=""
          onClick={() => backend.dockTaskView().catch(failed)}
        >
          <SquaresFour size={14} aria-hidden="true" />
          {t("dockDesktops.taskView")}
        </button>
      </div>
      <div className="desk-grid">
        {desktops.map((desktop, index) => {
          const name = desktop.name ?? t("dockDesktops.default", { number: String(index + 1) });
          const close = () => backend.dockCloseDesktop(index).catch(failed);
          return (
            <div key={index} className="desk-cell" style={tileStyle(index)}>
              <button
                type="button"
                className="desk-tile"
                role="menuitemradio"
                aria-checked={desktop.current}
                data-menu-item=""
                data-checked={desktop.current}
                title={name}
                onClick={() => backend.dockSwitchDesktop(index).catch(failed)}
                onKeyDown={(event) => {
                  if (event.key === "Delete" && canClose) close();
                }}
              >
                <span className="desk-tile__screen" aria-hidden="true">
                  <span className="desk-tile__number">{index + 1}</span>
                  <span className="desk-tile__base" />
                </span>
                <span className="desk-tile__name">{name}</span>
              </button>
              {/* With a single desktop there is nothing to close. Keyboard: Delete on the tile. */}
              {canClose && (
                <button
                  type="button"
                  className="desk-cell__close"
                  tabIndex={-1}
                  aria-label={t("dockDesktops.close", { name })}
                  title={t("dockDesktops.close", { name })}
                  onClick={close}
                >
                  <X size={10} weight="bold" aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
        <div className="desk-cell" style={tileStyle(desktops.length)}>
          <button
            type="button"
            className="desk-tile desk-tile--new"
            role="menuitem"
            data-menu-item=""
            onClick={() => backend.dockNewDesktop().catch(failed)}
          >
            <span className="desk-tile__screen" aria-hidden="true">
              <Plus size={18} />
            </span>
            <span className="desk-tile__name">{t("dockDesktops.new")}</span>
          </button>
        </div>
      </div>
    </MenuShell>
  );
}
