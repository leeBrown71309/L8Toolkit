import { useI18n } from "../../../../../i18n/i18n-context";
import type { StartCenter, StartOverview, StartWidget, WeatherSettings } from "../../../../../shared/types";
import { initials, runAction } from "../launcher-actions";
import { SearchField, ViewTabs, type LauncherNavigation, type LauncherView } from "../launcher-search";
import { AllApps, Results, useGreeting, useNow, type ResultsProps } from "../launcher-views";
import { Floating } from "../satellites";
import { ActionRail } from "./action-rail";
import { DashboardHome } from "./dashboard-home";
import { RecentBar } from "./recent-bar";
import { useStartImage } from "./start-image";
import { StartPicture } from "./start-picture";

import "./dashboard.css";

/** Who is there: opens the account's settings. */
function Profile({ name }: { name: string | null }) {
  const { t } = useI18n();
  const greeting = useGreeting(name, useNow());
  return (
    <button
      type="button"
      className="dash-profile"
      aria-label={t("launcher.account")}
      title={t("launcher.account")}
      onClick={() => runAction("account")}
    >
      <span className="dash-profile__avatar" aria-hidden="true">
        {initials(name)}
      </span>
      <span className="dash-profile__hello">{greeting}</span>
    </button>
  );
}

interface DashboardSceneProps {
  overview: StartOverview;
  navigation: LauncherNavigation;
  view: LauncherView;
  results: ResultsProps;
  center: StartCenter;
  imagePath: string | null;
  /** Percent. */
  imageScale: number;
  /** In "All apps", the picture slides to the left. */
  imageSlides: boolean;
  /** The places of the panel whose widget the user changed. */
  chosen: readonly StartWidget[];
  onChoose: (chosen: StartWidget[]) => void;
  weather: WeatherSettings | undefined;
  showPhone: boolean;
  focusMinutes: number;
  powerOpen: boolean;
  onTogglePower: () => void;
}

/**
 * The dashboard layout: the profile and the search in a bar on top, one wide
 * panel of widgets (or the user's picture among them), the actions in a card
 * on its right, and the recent apps in a bar below.
 *
 * The picture belongs to the panel, not to a view: it stays on the page from
 * one view to the other, and slides aside for "All apps" when asked to.
 */
export function DashboardScene(props: DashboardSceneProps) {
  const { overview, navigation, view, results, center, imagePath, imageScale, weather, focusMinutes } = props;
  const withImage = center === "image";
  const image = useStartImage(withImage ? imagePath : null);
  const side = view === "home" ? "center" : view === "apps" && props.imageSlides ? "left" : null;
  return (
    <>
      <Floating order={1} className="launcher-float--still dash-scene__top">
        <header className="launcher-bar dash-bar">
          <Profile name={overview.userName} />
          <SearchField navigation={navigation} />
          <ViewTabs navigation={navigation} />
        </header>
      </Floating>

      <main className="launcher-panel">
        <span className="launcher-panel__sheen" aria-hidden="true" />
        {withImage && image.state === "ready" && side && (
          <div className="dash-picture" data-side={side}>
            <StartPicture picture={image.picture} scale={imageScale} />
          </div>
        )}
        <div className="launcher-panel__view" key={view}>
          {view === "results" && <Results {...results} />}
          {view === "apps" && <AllApps />}
          {view === "home" && (
            <DashboardHome
              overview={overview}
              center={center}
              image={withImage ? image : null}
              chosen={props.chosen}
              onChoose={props.onChoose}
              weather={weather}
              focusMinutes={focusMinutes}
            />
          )}
        </div>
      </main>

      <Floating order={3} className="launcher-float--still dash-scene__rail">
        <ActionRail showPhone={props.showPhone} powerOpen={props.powerOpen} onTogglePower={props.onTogglePower} />
      </Floating>

      {overview.recent.length > 0 && (
        <Floating order={4} className="launcher-float--still dash-scene__recents">
          <RecentBar apps={overview.recent} />
        </Floating>
      )}
    </>
  );
}
