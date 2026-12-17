import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";

import { useI18n } from "../../../../i18n/i18n-context";
import { backend } from "../../../../shared/backend";
import type { AppSettings, LauncherBackdrop, StartOverview, StartWidget } from "../../../../shared/types";
import { useNowPlaying } from "../../../music/use-now-playing";
import { DashboardScene } from "./dashboard/dashboard-scene";
import { FloatingScene } from "./floating-scene";
import { failed, openResult, properName } from "./launcher-actions";
import { useSearch, type LauncherNavigation, type LauncherTab, type LauncherView } from "./launcher-search";
import { StageBackdrop, useFrostAlignment } from "./stage-backdrop";

import "./launcher.css";

/** Clicks on these stay in the panel; anywhere else on the stage closes it. */
const INSIDE_SELECTOR = ".launcher-panel, .launcher-float";
/** The timer's default focus period, until the settings arrive. */
const DEFAULT_FOCUS_MINUTES = 25;

interface LauncherProps {
  overview: StartOverview;
  /** Null until they are read, moments after the page loads. */
  settings: AppSettings | null;
  showPhone: boolean;
  /** The screen behind, captured small and blurred by Rust. */
  backdrop: LauncherBackdrop;
  /** Closing: the exit plays, then Rust hides the window. */
  leaving: boolean;
  /** CSS px the dock covers at the bottom: the panel stands above it. */
  dockHeight: number;
  shown: boolean;
  onClose: (restoreFocus: boolean) => void;
}

/**
 * L8's Start panel, staged over the whole screen above the dock: the screen
 * dims and blurs behind one of two layouts, chosen in the settings. The
 * search, the keyboard and closing are the same in both.
 */
export function Launcher(props: LauncherProps) {
  const { overview: raw, settings, showPhone, backdrop, dockHeight, shown, leaving, onClose } = props;
  const { t } = useI18n();
  const overview = useMemo(() => ({ ...raw, userName: properName(raw.userName) }), [raw]);
  const layout = settings?.dock.startLayout ?? "dashboard";
  const center = settings?.dock.startCenter ?? "widgets";
  // The dashboard's widgets read what is playing themselves.
  const media = useNowPlaying(layout === "floating");
  const [tab, setTab] = useState<LauncherTab>("home");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [powerOpen, setPowerOpen] = useState(false);
  const results = useSearch(query);
  const slides = settings?.dock.startImageSlides ?? true;
  // Shown at once; the settings follow once saved.
  const saved = settings?.dock.startWidgets;
  const [chosen, setChosen] = useState<readonly StartWidget[] | null>(null);
  useEffect(() => setChosen(null), [saved]);
  const chooseWidgets = (next: StartWidget[]) => {
    setChosen(next);
    if (!settings) return;
    const dock = { ...settings.dock, startWidgets: next };
    backend.updateSettings({ ...settings, dock }).catch(failed("save the Start panel's widgets"));
  };
  const view: LauncherView = query.trim() ? "results" : tab;
  const inputRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  // Re-aligned when the layout changes: another view, the music card coming or going.
  useFrostAlignment(stageRef, backdrop.frost, `${layout}:${center}:${view}:${media ? "media" : ""}:${shown}`);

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

  const navigation: LauncherNavigation = {
    tab,
    query,
    inputRef,
    onQuery: setQuery,
    onTab: (next) => {
      setQuery("");
      setTab(next);
    },
  };
  const scene = {
    overview,
    navigation,
    view,
    results: { results, selected, query: query.trim() },
    showPhone,
    focusMinutes: settings?.timer.focusMinutes ?? DEFAULT_FOCUS_MINUTES,
    powerOpen,
    onTogglePower: () => setPowerOpen((open) => !open),
  };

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

      <div
        className="launcher-scene"
        data-layout={layout}
        data-center={center}
        data-view={view}
        data-slides={slides}
        style={{ "--dock-height": `${dockHeight}px` } as CSSProperties}
      >
        {layout === "floating" ? (
          <FloatingScene {...scene} media={media} />
        ) : (
          <DashboardScene
            {...scene}
            center={center}
            imagePath={settings?.dock.startImage ?? null}
            imageScale={settings?.dock.startImageScale ?? 100}
            imageSlides={slides}
            chosen={chosen ?? saved ?? []}
            onChoose={chooseWidgets}
            weather={settings?.desktop.weather}
          />
        )}
      </div>
    </div>
  );
}
