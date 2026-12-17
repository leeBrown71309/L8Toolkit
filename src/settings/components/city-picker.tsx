import { MagnifyingGlass, MapPin } from "@phosphor-icons/react";
import { useEffect, useState } from "react";

import { useI18n } from "../../i18n/i18n-context";
import { backend } from "../../shared/backend";
import type { WeatherPlace } from "../../shared/types";

import "./city-picker.css";

/** Asked once the typing pauses, not at each letter. */
const SEARCH_DELAY_MS = 350;
const MIN_LETTERS = 2;

interface CityPickerProps {
  value: WeatherPlace | null;
  disabled: boolean;
  onChange: (place: WeatherPlace) => void;
}

type Search = { state: "idle" | "searching" | "failed" } | { state: "done"; places: WeatherPlace[] };

/** The weather's city: shows the chosen one, and searches another as it is typed. */
export function CityPicker({ value, disabled, onChange }: CityPickerProps) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState<string | null>(null);
  const [search, setSearch] = useState<Search>({ state: "idle" });
  const wanted = query?.trim() ?? "";

  useEffect(() => {
    if (wanted.length < MIN_LETTERS) {
      setSearch({ state: "idle" });
      return;
    }
    let alive = true;
    setSearch({ state: "searching" });
    const timer = window.setTimeout(() => {
      backend
        .weatherSearch(wanted, locale.slice(0, 2))
        .then((places) => {
          if (alive) setSearch({ state: "done", places });
        })
        .catch((error: unknown) => {
          console.error("Cannot search a city", error);
          if (alive) setSearch({ state: "failed" });
        });
    }, SEARCH_DELAY_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [wanted, locale]);

  const pick = (place: WeatherPlace) => {
    onChange(place);
    setQuery(null);
  };
  const places = search.state === "done" ? search.places : [];
  const message =
    search.state === "failed"
      ? t("desktopSettings.weather.offline")
      : search.state === "done" && places.length === 0
        ? t("desktopSettings.weather.unknown")
        : null;

  return (
    <div
      className="city-picker"
      onBlur={(event) => {
        // Leaving without picking keeps the former city.
        if (!event.currentTarget.contains(event.relatedTarget)) setQuery(null);
      }}
    >
      <label className="city-picker__field">
        {query === null && value ? <MapPin size={15} weight="fill" /> : <MagnifyingGlass size={15} />}
        <input
          type="text"
          value={query ?? value?.name ?? ""}
          placeholder={t("desktopSettings.weather.search")}
          aria-label={t("desktopSettings.weather.city")}
          disabled={disabled}
          spellCheck={false}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            const [first] = places;
            if (event.key === "Enter" && first) pick(first);
            if (event.key === "Escape") setQuery(null);
          }}
        />
      </label>
      {query !== null && (places.length > 0 || message) && (
        <div className="city-picker__list">
          {places.map((place) => (
            <button key={`${place.latitude} ${place.longitude}`} type="button" onClick={() => pick(place)}>
              <b>{place.name}</b>
              <span>{place.region}</span>
            </button>
          ))}
          {message && <p role="status">{message}</p>}
        </div>
      )}
    </div>
  );
}
