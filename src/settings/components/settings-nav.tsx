import { CaretDown } from "@phosphor-icons/react";
import { Fragment, useEffect, useState } from "react";

import { useI18n } from "../../i18n/i18n-context";
import {
  groupOfSection,
  NAVIGATION_FOOTER,
  NAVIGATION_GROUPS,
  type NavigationGroupKey,
  type NavigationItem,
  type SectionKey,
} from "../navigation";

/** Which groups the user folded; a per-window convenience, not a setting. */
const COLLAPSED_STORAGE_KEY = "l8.settings.collapsedGroups";

function readCollapsedGroups(): Set<NavigationGroupKey> {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(COLLAPSED_STORAGE_KEY) ?? "[]");
    const known = new Set<string>(NAVIGATION_GROUPS.map(({ key }) => key));
    if (!Array.isArray(stored)) return new Set();
    return new Set(stored.filter((key): key is NavigationGroupKey => typeof key === "string" && known.has(key)));
  } catch (error) {
    console.warn("Cannot read the folded settings groups", error);
    return new Set();
  }
}

function storeCollapsedGroups(groups: Set<NavigationGroupKey>): void {
  try {
    window.localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify([...groups]));
  } catch (error) {
    console.warn("Cannot remember the folded settings groups", error);
  }
}

interface SettingsNavProps {
  section: SectionKey;
  updatePending: boolean;
  onSelect: (section: SectionKey) => void;
}

/**
 * The settings sidebar: features grouped by where they live (Notch, Dock),
 * each group folding away, then the app-wide sections.
 */
export function SettingsNav({ section, updatePending, onSelect }: SettingsNavProps) {
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useState(readCollapsedGroups);

  // Reaching a section another way (the tray, a link) unfolds its group.
  const activeGroup = groupOfSection(section);
  useEffect(() => {
    if (!activeGroup) return;
    setCollapsed((current) => {
      if (!current.has(activeGroup)) return current;
      const next = new Set(current);
      next.delete(activeGroup);
      storeCollapsedGroups(next);
      return next;
    });
  }, [activeGroup]);

  const toggleGroup = (group: NavigationGroupKey) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      storeCollapsedGroups(next);
      return next;
    });
  };

  const renderItem = ({ key, labelKey, icon: Glyph, captionKey }: NavigationItem) => (
    <Fragment key={key}>
      {captionKey && <div className="settings-nav__caption">{t(captionKey)}</div>}
      <button
        type="button"
        className="settings-nav__item"
        aria-current={section === key ? "page" : undefined}
        onClick={() => onSelect(key)}
      >
        <Glyph size={17} />
        {t(labelKey)}
        {key === "updates" && updatePending && (
          <span className="settings-nav__dot" role="status" aria-label={t("updates.badge")} />
        )}
      </button>
    </Fragment>
  );

  return (
    <nav className="settings-nav__items" aria-label={t("settings.sections")}>
      {NAVIGATION_GROUPS.map(({ key, labelKey, icon: Glyph, items }) => {
        const expanded = !collapsed.has(key);
        const itemsId = `settings-nav-group-${key}`;
        return (
          <div key={key} className="settings-nav__group" data-expanded={expanded}>
            <button
              type="button"
              className="settings-nav__group-toggle"
              aria-expanded={expanded}
              aria-controls={itemsId}
              data-holds-active={!expanded && activeGroup === key}
              onClick={() => toggleGroup(key)}
            >
              <Glyph size={17} />
              {t(labelKey)}
              <CaretDown className="settings-nav__caret" size={12} weight="bold" />
            </button>
            <div id={itemsId} className="settings-nav__group-items" inert={!expanded}>
              <div className="settings-nav__group-inner">{items.map(renderItem)}</div>
            </div>
          </div>
        );
      })}
      <div className="settings-nav__footer">{NAVIGATION_FOOTER.map(renderItem)}</div>
    </nav>
  );
}
