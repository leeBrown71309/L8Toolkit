import { useState, type MouseEvent } from "react";

import { useI18n } from "../../../i18n/i18n-context";
import { backend } from "../../../shared/backend";
import type { TrayClick, TrayIconView } from "../../../shared/types";
import { runAction } from "../use-status-area";

/** Icons shown in the pill itself; the others are behind the "+n". */
const PILL_ICONS = 3;

/** The icons in the pill: the first few side by side, then how many more. */
export function TrayPill({ icons }: { icons: TrayIconView[] }) {
  const shown = icons.slice(0, PILL_ICONS);
  const more = icons.length - shown.length;
  return (
    <span className="tray-pill" aria-hidden="true">
      {shown.map((icon) => (
        <img key={icon.id} src={icon.icon} alt="" width={15} height={15} draggable={false} />
      ))}
      {more > 0 && <span className="tray-pill__more">+{more}</span>}
    </span>
  );
}

export function TraySummary({ icons }: { icons: TrayIconView[] }) {
  const { t } = useI18n();
  return (
    <span className="status-summary__line">
      <strong>{t("status.tray.count", { count: icons.length })}</strong>
    </span>
  );
}

/** The centre of a clicked element, in the window (CSS px): where the app's menu goes. */
function anchorOf(event: MouseEvent<HTMLElement>): [number, number] {
  const box = event.currentTarget.getBoundingClientRect();
  return [box.left + box.width / 2, box.top + box.height / 2];
}

interface TrayPanelProps {
  icons: TrayIconView[];
  /** Folds the panel once the app opens its window. */
  onDone: () => void;
}

/**
 * Every background app's icon. A click goes to the app exactly as from the
 * taskbar: left opens it, right shows its own menu, double click too.
 */
export function TrayPanel({ icons, onDone }: TrayPanelProps) {
  const { t } = useI18n();
  const [pointed, setPointed] = useState<TrayIconView | null>(null);

  const send = (icon: TrayIconView, click: TrayClick, event: MouseEvent<HTMLElement>) => {
    const [x, y] = anchorOf(event);
    runAction(backend.statusAreaTrayClick(icon.id, click, x, y), "pass the click to the app");
    // A left click opens the app: the panel steps away. A right click only
    // opens the app's menu: the panel stays, for the next app.
    if (click !== "right") onDone();
  };

  return (
    <div className="status-panel__body">
      <div className="tray-grid" role="group" aria-label={t("status.tray.title")} onPointerLeave={() => setPointed(null)}>
        {icons.map((icon) => (
          <button
            key={icon.id}
            type="button"
            className="tray-grid__icon"
            aria-label={icon.tooltip}
            onPointerEnter={() => setPointed(icon)}
            onFocus={() => setPointed(icon)}
            onClick={(event) => {
              // The second click of a double click is handled below.
              if (event.detail <= 1) send(icon, "left", event);
            }}
            onDoubleClick={(event) => send(icon, "double", event)}
            onContextMenu={(event) => {
              event.preventDefault();
              send(icon, "right", event);
            }}
          >
            <img src={icon.icon} alt="" width={22} height={22} draggable={false} />
          </button>
        ))}
      </div>
      <p className="tray-label" aria-live="polite">
        {pointed ? pointed.tooltip : t("status.tray.hint")}
      </p>
    </div>
  );
}
