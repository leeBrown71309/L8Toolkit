import { useEffect, useMemo, useState } from "react";

import { useI18n } from "../../../../i18n/i18n-context";
import { backend } from "../../../../shared/backend";
import type { SearchResult, StartOverview } from "../../../../shared/types";
import { DesktopCard, FocusCard, PcCard } from "./activity-cards";
import { failed, openResult } from "./launcher-actions";
import { ResultIcon } from "./result-icon";

/** The clock only shows minutes. */
const CLOCK_TICK_MS = 15_000;
const MORNING_ENDS = 12;
const AFTERNOON_ENDS = 18;

export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), CLOCK_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** "Good morning, Lee". */
export function useGreeting(name: string | null, now: Date): string {
  const { t } = useI18n();
  const hour = now.getHours();
  const greetingKey =
    hour < MORNING_ENDS ? "launcher.morning" : hour < AFTERNOON_ENDS ? "launcher.afternoon" : "launcher.evening";
  const hello = t(greetingKey);
  const firstName = name?.split(/\s+/)[0];
  return firstName ? `${hello}, ${firstName}` : hello;
}

function Greeting({ name }: { name: string | null }) {
  const { locale } = useI18n();
  const now = useNow();
  const greeting = useGreeting(name, now);
  const date = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(now);
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(now);
  return (
    <header className="launcher-greeting">
      <span className="launcher-greeting__text">
        <span className="launcher-greeting__hello">{greeting}</span>
        <span className="launcher-greeting__date">{date}</span>
      </span>
      <time className="launcher-greeting__time">{time}</time>
    </header>
  );
}

export function AppTile({ result }: { result: SearchResult }) {
  return (
    <button type="button" className="launcher-tile" title={result.title} onClick={() => openResult(result)}>
      <span className="launcher-tile__icon">
        <ResultIcon result={result} size={40} />
      </span>
      <span className="launcher-tile__label">{result.title}</span>
    </button>
  );
}

interface HomeProps {
  overview: StartOverview;
  focusMinutes: number;
}

/** Who and when, what the PC is doing, then the apps the user reaches for. */
export function Home({ overview, focusMinutes }: HomeProps) {
  const { t } = useI18n();
  return (
    <div className="launcher-home">
      <Greeting name={overview.userName} />

      <section className="launcher-section" aria-label={t("launcher.activity")}>
        <h2 className="launcher-heading">{t("launcher.activity")}</h2>
        <div className="launcher-activities">
          <FocusCard focusMinutes={focusMinutes} />
          <PcCard system={overview.system} />
          <DesktopCard desktops={overview.desktops} />
        </div>
      </section>

      <section className="launcher-section" aria-label={t("launcher.pinned")}>
        <h2 className="launcher-heading">{t("launcher.pinned")}</h2>
        {overview.frequent.length > 0 ? (
          <div className="launcher-grid">
            {overview.frequent.map((result) => (
              <AppTile key={result.id} result={result} />
            ))}
          </div>
        ) : (
          <p className="launcher-empty">{t("launcher.pinned.empty")}</p>
        )}
      </section>
    </div>
  );
}

/** Every installed app, by first letter. Icons load as rows scroll near. */
export function AllApps() {
  const { t } = useI18n();
  const [apps, setApps] = useState<SearchResult[] | null>(null);
  useEffect(() => {
    backend.startAllApps().then(setApps).catch(failed("list the apps"));
  }, []);
  const groups = useMemo(() => {
    const byLetter = new Map<string, SearchResult[]>();
    for (const app of apps ?? []) {
      const first = app.title.trim().charAt(0).toUpperCase();
      const letter = /\p{L}/u.test(first) ? first.normalize("NFD").charAt(0) : "#";
      byLetter.set(letter, [...(byLetter.get(letter) ?? []), app]);
    }
    return [...byLetter.entries()];
  }, [apps]);

  if (!apps) return <div className="launcher-apps" aria-busy="true" />;
  return (
    <div className="launcher-apps" aria-label={t("launcher.allApps")}>
      {groups.map(([letter, items]) => (
        <section key={letter} className="launcher-apps__group" aria-label={letter}>
          <h2 className="launcher-apps__letter">{letter}</h2>
          <div className="launcher-apps__list">
            {items.map((result) => (
              <button key={result.id} type="button" className="launcher-row" onClick={() => openResult(result)}>
                <ResultIcon result={result} size={26} lazy />
                <span className="launcher-row__title">{result.title}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export interface ResultsProps {
  results: SearchResult[] | null;
  selected: number;
  query: string;
}

export function Results({ results, selected, query }: ResultsProps) {
  const { t } = useI18n();
  if (!results) return <div className="launcher-results" aria-busy="true" />;
  if (results.length === 0) {
    return <p className="launcher-empty launcher-results__empty">{t("launcher.results.empty", { query })}</p>;
  }
  return (
    <div className="launcher-results" role="listbox" aria-label={t("launcher.search")}>
      {results.map((result, index) => (
        <button
          key={result.id}
          type="button"
          role="option"
          aria-selected={index === selected}
          className="launcher-row launcher-row--result"
          data-selected={index === selected}
          onClick={() => openResult(result)}
        >
          <ResultIcon result={result} size={28} />
          <span className="launcher-row__text">
            <span className="launcher-row__title">{result.title}</span>
            <span className="launcher-row__subtitle">{result.subtitle}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
