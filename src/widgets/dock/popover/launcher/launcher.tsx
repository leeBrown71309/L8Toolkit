import { MagnifyingGlass } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";

import { useI18n } from "../../../../i18n/i18n-context";
import { backend } from "../../../../shared/backend";
import type { LauncherBackdrop, SearchResult, StartOverview } from "../../../../shared/types";
import { useNowPlaying } from "../../../music/use-now-playing";
import { failed, openResult, properName } from "./launcher-actions";
import { AllApps, Home, Results } from "./launcher-views";
import { AvatarOrb, Floating, NowPlayingCard, PhoneCard, PowerOrb, QuickAccess } from "./satellites";
import { StageBackdrop, useFrostAlignment } from "./stage-backdrop";

import "./launcher.css";

type Tab = "home" | "apps";

/** Results shown while typing: the best few, like the notch's search. */
const MAX_RESULTS = 9;
/** Typing settles this long before the search runs. */
const SEARCH_DEBOUNCE_MS = 90;
/** Clicks on these stay in the panel; anywhere else on the stage closes it. */
const INSIDE_SELECTOR = ".launcher-panel, .launcher-float";

interface LauncherProps {
  overview: StartOverview;
  showPhone: boolean;
  /** The screen behind, captured small and blurred by Rust. */
  backdrop: LauncherBackdrop;
  /** Closing: the exit plays, then Rust hides the window. */
  leaving: boolean;
  /** CSS px the dock covers at the bottom: the panel stands above it. */
  dockHeight: number;
  focusMinutes: number;
  shown: boolean;
  onClose: (restoreFocus: boolean) => void;
}

function useSearch(query: string) {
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

/**
 * L8's Start panel, staged over the whole screen above the dock: the screen
 * dims and blurs, a glass panel holds the greeting, the activity and the
 * apps, and smaller pieces (quick access, what is playing, the phone, power)
 * float around it on their own, like ornaments around a window in space.
 */
export function Launcher(props: LauncherProps) {
  const { overview: raw, showPhone, backdrop, dockHeight, focusMinutes, shown, leaving, onClose } = props;
  const { t } = useI18n();
  const overview = useMemo(() => ({ ...raw, userName: properName(raw.userName) }), [raw]);
  const media = useNowPlaying(true);
  const [tab, setTab] = useState<Tab>("home");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [powerOpen, setPowerOpen] = useState(false);
  const results = useSearch(query);
  const view = query.trim() ? "results" : tab;
  const inputRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  // Re-aligned when the layout changes: another view, the music card coming or going.
  useFrostAlignment(stageRef, backdrop.frost, `${view}:${media ? "media" : ""}:${shown}`);

  // On screen: typing goes straight to the search.
  useEffect(() => {
    if (shown) inputRef.current?.focus({ preventScroll: true });
  }, [shown]);
  useEffect(() => setSelected(0), [results]);

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      if (powerOpen) setPowerOpen(false);
      else if (query) setQuery("");
      else onClose(true);
      return;
    }
    if (!results?.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setSelected((current) => (current + step + results.length) % results.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const result = results[selected];
      if (result) openResult(result);
    }
  };

  const handleStagePointerDown = (event: PointerEvent) => {
    const target = event.target as HTMLElement;
    if (!target.closest(INSIDE_SELECTOR)) onClose(true);
    else if (powerOpen && !target.closest(".launcher-power")) setPowerOpen(false);
  };

  const sideCount = (media ? 1 : 0) + (showPhone ? 1 : 0);

  return (
    <div
      ref={stageRef}
      className="launcher-stage"
      data-shown={shown && !leaving}
      data-leaving={leaving}
      data-frosted={backdrop.frost !== null}
      data-dimmed={backdrop.dim}
      role="dialog"
      aria-label={t("launcher.label")}
      onKeyDown={handleKeyDown}
      onPointerDown={handleStagePointerDown}
    >
      {backdrop.stage && <StageBackdrop key={backdrop.stage.length} source={backdrop.stage} />}
      <div className="launcher-stage__dim" aria-hidden="true" />

      <div className="launcher-scene" data-view={view} style={{ "--dock-height": `${dockHeight}px` } as CSSProperties}>
        <div className="launcher-scene__avatar">
          <Floating order={0}>
            <AvatarOrb name={overview.userName} />
          </Floating>
        </div>

        <div className="launcher-scene__top">
          <Floating order={1} className="launcher-float--still">
            <div className="launcher-bar">
              <label className="launcher-search">
                <MagnifyingGlass size={18} />
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  placeholder={t("launcher.search")}
                  aria-label={t("launcher.search")}
                  spellCheck={false}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <div className="launcher-tabs" role="tablist" data-tab={query.trim() ? "none" : tab}>
                <span className="launcher-tabs__pill" aria-hidden="true" />
                {(["home", "apps"] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={tab === key && !query}
                    className="launcher-tabs__tab"
                    onClick={() => {
                      setQuery("");
                      setTab(key);
                    }}
                  >
                    {t(key === "home" ? "launcher.home" : "launcher.allApps")}
                  </button>
                ))}
              </div>
            </div>
          </Floating>
        </div>

        <div className="launcher-scene__rail">
          <QuickAccess firstOrder={2} />
        </div>

        <main className="launcher-panel">
          <span className="launcher-panel__sheen" aria-hidden="true" />
          <div className="launcher-panel__view" key={view}>
            {view === "results" && <Results results={results} selected={selected} query={query.trim()} />}
            {view === "home" && <Home overview={overview} focusMinutes={focusMinutes} />}
            {view === "apps" && <AllApps />}
          </div>
        </main>

        <aside className="launcher-scene__side" data-count={sideCount}>
          {media && (
            <Floating order={6}>
              <NowPlayingCard media={media} />
            </Floating>
          )}
          {showPhone && (
            <Floating order={7}>
              <PhoneCard />
            </Floating>
          )}
          <Floating order={8} className="launcher-float--end">
            <PowerOrb open={powerOpen} onToggle={() => setPowerOpen((open) => !open)} />
          </Floating>
        </aside>
      </div>
    </div>
  );
}
