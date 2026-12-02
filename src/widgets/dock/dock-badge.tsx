import { useI18n } from "../../i18n/i18n-context";

/** Past this many the badge reads "99+": it must stay small on the icon. */
const MAX_BADGE_COUNT = 99;

interface DockBadgeProps {
  /** What the app's windows count (unread messages), 0 for nothing. */
  count: number;
  /** A window of the app asks for attention. */
  attention: boolean;
}

/**
 * What an icon has to tell: a number when its windows count something, else a
 * dot when one asks for attention. Nothing when there is neither.
 */
export function DockBadge({ count, attention }: DockBadgeProps) {
  const { t } = useI18n();
  if (count > 0) {
    return (
      <span className="dock-badge" role="img" aria-label={t("dock.badge", { count: String(count) })}>
        {count > MAX_BADGE_COUNT ? `${MAX_BADGE_COUNT}+` : count}
      </span>
    );
  }
  if (attention) return <span className="dock-badge dock-badge--dot" role="img" aria-label={t("dock.attention")} />;
  return null;
}
