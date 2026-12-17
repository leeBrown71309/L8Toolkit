import { MagnifyingGlass } from "@phosphor-icons/react";
import { useEffect, useState, type RefObject } from "react";

import { useI18n } from "../../../../i18n/i18n-context";
import { backend } from "../../../../shared/backend";
import type { SearchResult } from "../../../../shared/types";
import { failed } from "./launcher-actions";

export type LauncherTab = "home" | "apps";
/** What the panel shows: a tab, or the results while something is typed. */
export type LauncherView = LauncherTab | "results";

/** Results shown while typing: the best few, like the notch's search. */
const MAX_RESULTS = 9;
/** Typing settles this long before the search runs. */
const SEARCH_DEBOUNCE_MS = 90;

export function useSearch(query: string): SearchResult[] | null {
  const [results, setResults] = useState<SearchResult[] | null>(null);
  useEffect(() => {
    const text = query.trim();
    if (!text) {
      setResults(null);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      backend
        .search(text)
        .then((sections) => {
          if (alive) setResults(sections.flatMap((section) => section.items).slice(0, MAX_RESULTS));
        })
        .catch(failed("search"));
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query]);
  return results;
}

/** What both layouts need of the search and the tabs. */
export interface LauncherNavigation {
  tab: LauncherTab;
  query: string;
  inputRef: RefObject<HTMLInputElement | null>;
  onQuery: (query: string) => void;
  onTab: (tab: LauncherTab) => void;
}

export function SearchField({ navigation }: { navigation: LauncherNavigation }) {
  const { t } = useI18n();
  return (
    <label className="launcher-search">
      <MagnifyingGlass size={18} />
      <input
        ref={navigation.inputRef}
        type="text"
        value={navigation.query}
        placeholder={t("launcher.search")}
        aria-label={t("launcher.search")}
        spellCheck={false}
        onChange={(event) => navigation.onQuery(event.target.value)}
      />
    </label>
  );
}

export function ViewTabs({ navigation }: { navigation: LauncherNavigation }) {
  const { t } = useI18n();
  const { tab, query, onTab } = navigation;
  return (
    <div className="launcher-tabs" role="tablist" data-tab={query.trim() ? "none" : tab}>
      <span className="launcher-tabs__pill" aria-hidden="true" />
      {(["home", "apps"] as const).map((key) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={tab === key && !query}
          className="launcher-tabs__tab"
          onClick={() => onTab(key)}
        >
          {t(key === "home" ? "launcher.home" : "launcher.allApps")}
        </button>
      ))}
    </div>
  );
}
