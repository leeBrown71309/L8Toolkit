import type { NowPlaying, StartOverview } from "../../../../shared/types";
import { SearchField, ViewTabs, type LauncherNavigation, type LauncherView } from "./launcher-search";
import { AllApps, Home, Results, type ResultsProps } from "./launcher-views";
import { AvatarOrb, Floating, NowPlayingCard, PhoneCard, PowerOrb, QuickAccess } from "./satellites";

interface FloatingSceneProps {
  overview: StartOverview;
  navigation: LauncherNavigation;
  view: LauncherView;
  results: ResultsProps;
  media: NowPlaying | null;
  showPhone: boolean;
  focusMinutes: number;
  powerOpen: boolean;
  onTogglePower: () => void;
}

/**
 * The floating layout: a glass panel holds the greeting, the activity and the
 * apps; quick access, what is playing, the phone and power float around it on
 * their own, like ornaments around a window in space.
 */
export function FloatingScene(props: FloatingSceneProps) {
  const { overview, navigation, view, results, media, showPhone, focusMinutes, powerOpen, onTogglePower } = props;
  const sideCount = (media ? 1 : 0) + (showPhone ? 1 : 0);
  return (
    <>
      <div className="launcher-scene__avatar">
        <Floating order={0}>
          <AvatarOrb name={overview.userName} />
        </Floating>
      </div>

      <div className="launcher-scene__top">
        <Floating order={1} className="launcher-float--still">
          <div className="launcher-bar">
            <SearchField navigation={navigation} />
            <ViewTabs navigation={navigation} />
          </div>
        </Floating>
      </div>

      <div className="launcher-scene__rail">
        <QuickAccess firstOrder={2} />
      </div>

      <main className="launcher-panel">
        <span className="launcher-panel__sheen" aria-hidden="true" />
        <div className="launcher-panel__view" key={view}>
          {view === "results" && <Results {...results} />}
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
          <PowerOrb open={powerOpen} onToggle={onTogglePower} />
        </Floating>
      </aside>
    </>
  );
}
