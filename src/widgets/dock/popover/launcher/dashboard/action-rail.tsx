import { DeviceMobile, FolderOpen, Power, type Icon } from "@phosphor-icons/react";

import { useI18n } from "../../../../../i18n/i18n-context";
import type { MessageKey } from "../../../../../i18n/messages/en";
import type { StartAction } from "../../../../../shared/types";
import { runAction } from "../launcher-actions";
import { PowerMenu, QUICK_ACCESS } from "../satellites";

interface RailAction {
  action: StartAction;
  labelKey: MessageKey;
  icon: Icon;
}

const FILE_EXPLORER: RailAction = { action: "fileExplorer", labelKey: "launcher.files", icon: FolderOpen };
const PHONE: RailAction = { action: "phone", labelKey: "launcher.phone", icon: DeviceMobile };
/** The settings, then the files: the whole PC first, then the user's folders. */
const [SETTINGS, ...FOLDERS] = QUICK_ACCESS;

interface ActionRailProps {
  showPhone: boolean;
  powerOpen: boolean;
  onTogglePower: () => void;
}

/** Every basic action in one rounded card, power last. */
export function ActionRail({ showPhone, powerOpen, onTogglePower }: ActionRailProps) {
  const { t } = useI18n();
  const actions = [SETTINGS, FILE_EXPLORER, ...FOLDERS, showPhone ? PHONE : undefined].filter(
    (entry): entry is RailAction => entry !== undefined,
  );
  return (
    <nav className="launcher-glass dash-rail" aria-label={t("launcher.quick")}>
      {actions.map(({ action, labelKey, icon: Glyph }) => (
        <button
          key={action}
          type="button"
          className="dash-rail__button"
          aria-label={t(labelKey)}
          onClick={() => runAction(action)}
        >
          <Glyph size={21} weight="duotone" />
          <span className="dash-rail__label" aria-hidden="true">
            {t(labelKey)}
          </span>
        </button>
      ))}
      <span className="dash-rail__separator" aria-hidden="true" />
      <div className="launcher-power">
        {powerOpen && <PowerMenu />}
        <button
          type="button"
          className="dash-rail__button dash-rail__button--power"
          aria-label={t("launcher.power")}
          aria-expanded={powerOpen}
          onClick={onTogglePower}
        >
          <Power size={20} weight="bold" />
          <span className="dash-rail__label" aria-hidden="true">
            {t("launcher.power")}
          </span>
        </button>
      </div>
    </nav>
  );
}
