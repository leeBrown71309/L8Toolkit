import { useI18n } from "../../../../../i18n/i18n-context";
import { backend } from "../../../../../shared/backend";
import type { RecentApp } from "../../../../../shared/types";
import { useShellIcon } from "../../../../../shared/use-shell-icon";
import { failed } from "../launcher-actions";

function RecentChip({ app }: { app: RecentApp }) {
  const icon = useShellIcon(app.executable);
  return (
    <button
      type="button"
      className="dash-recent"
      data-running={app.running}
      title={app.name}
      onClick={() => backend.startOpenRecent(app.id).catch(failed("open the recent app"))}
    >
      <span className="launcher-icon dash-recent__icon" aria-hidden="true">
        {icon && <img src={icon} alt="" draggable={false} />}
      </span>
      <span className="dash-recent__name">{app.name}</span>
    </button>
  );
}

/** The apps worked in last, by name: the dock below already shows bare icons. */
export function RecentBar({ apps }: { apps: RecentApp[] }) {
  const { t } = useI18n();
  return (
    <nav className="launcher-glass dash-recents" aria-label={t("launcher.recent")}>
      {apps.map((app) => (
        <RecentChip key={app.id} app={app} />
      ))}
    </nav>
  );
}
