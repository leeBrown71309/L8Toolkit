//! The weather of the desktop widgets, from Open-Meteo (open data, no account
//! and no key). Only the coordinates of the city the user picked are sent;
//! nothing is asked to Windows' location service.

use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::settings::{SettingsStore, TemperatureUnit, WeatherPlace};
use crate::web_client::{client, read_json};

const FORECAST_URL: &str = "https://api.open-meteo.com/v1/forecast";
const PLACES_URL: &str = "https://geocoding-api.open-meteo.com/v1/search";
/// Open-Meteo renews its current conditions every 15 minutes.
const FRESH_FOR: Duration = Duration::from_secs(15 * 60);
/// Without a connection, an older forecast is better than none, up to there.
const KEPT_FOR: Duration = Duration::from_secs(6 * 60 * 60);
/// Percent.
const UNLIKELY_RAIN: f64 = 25.0;
const HOURS: usize = 12;
const DAYS: usize = 7;
const MAX_PLACES: usize = 6;
const MAX_QUERY_LENGTH: usize = 80;

/// What the sky looks like, from the WMO codes forecasts use.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Sky {
    Clear,
    PartlyCloudy,
    Cloudy,
    Fog,
    Drizzle,
    Rain,
    Snow,
    Storm,
}

impl Sky {
    fn from_code(code: u8) -> Self {
        match code {
            0 | 1 => Self::Clear,
            2 => Self::PartlyCloudy,
            45 | 48 => Self::Fog,
            51..=57 => Self::Drizzle,
            61..=67 | 80..=82 => Self::Rain,
            71..=77 | 85 | 86 => Self::Snow,
            95..=99 => Self::Storm,
            _ => Self::Cloudy,
        }
    }

    /// A day's code is the worst of its hours: one unlikely drop would make
    /// the whole day rainy.
    fn of_day(code: u8, rain_chance: Option<f64>) -> Self {
        let sky = Self::from_code(code);
        let wet = matches!(sky, Self::Drizzle | Self::Rain);
        if wet && rain_chance.is_some_and(|chance| chance < UNLIKELY_RAIN) {
            return Self::PartlyCloudy;
        }
        sky
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Forecast {
    pub place: String,
    /// IANA name: hours and days are the place's own.
    pub time_zone: String,
    pub unit: TemperatureUnit,
    pub updated_at_ms: u64,
    pub now: CurrentWeather,
    pub hours: Vec<HourWeather>,
    /// Today first.
    pub days: Vec<DayWeather>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CurrentWeather {
    pub temperature: f64,
    pub feels_like: f64,
    pub sky: Sky,
    pub daylight: bool,
    /// Percent.
    pub humidity: f64,
    /// km/h.
    pub wind: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HourWeather {
    pub at_ms: i64,
    pub temperature: f64,
    pub sky: Sky,
    pub daylight: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayWeather {
    pub at_ms: i64,
    pub high: f64,
    pub low: f64,
    pub sky: Sky,
    /// Percent; None when the model does not say.
    pub rain_chance: Option<f64>,
}

#[derive(Deserialize)]
struct RawForecast {
    timezone: String,
    current: RawCurrent,
    hourly: RawHours,
    daily: RawDays,
}

#[derive(Deserialize)]
struct RawCurrent {
    temperature_2m: f64,
    apparent_temperature: f64,
    weather_code: u8,
    is_day: u8,
    relative_humidity_2m: f64,
    wind_speed_10m: f64,
}

/// Open-Meteo gives columns; a value can be missing at the end of a model.
#[derive(Deserialize)]
struct RawHours {
    time: Vec<i64>,
    temperature_2m: Vec<Option<f64>>,
    weather_code: Vec<Option<u8>>,
    is_day: Vec<Option<u8>>,
}

#[derive(Deserialize)]
struct RawDays {
    time: Vec<i64>,
    temperature_2m_max: Vec<Option<f64>>,
    temperature_2m_min: Vec<Option<f64>>,
    weather_code: Vec<Option<u8>>,
    #[serde(default)]
    precipitation_probability_max: Vec<Option<f64>>,
}

fn cell<T: Copy>(column: &[Option<T>], index: usize) -> Option<T> {
    column.get(index).copied().flatten()
}

impl RawForecast {
    fn into_forecast(self, place: String, unit: TemperatureUnit, updated_at_ms: u64) -> Forecast {
        let Self { timezone, current, hourly, daily } = self;
        let hours = hourly.time.iter().enumerate().filter_map(|(index, time)| {
            Some(HourWeather {
                at_ms: time * 1000,
                temperature: cell(&hourly.temperature_2m, index)?,
                sky: Sky::from_code(cell(&hourly.weather_code, index)?),
                daylight: cell(&hourly.is_day, index) != Some(0),
            })
        });
        let days = daily.time.iter().enumerate().filter_map(|(index, time)| {
            let rain_chance = cell(&daily.precipitation_probability_max, index);
            Some(DayWeather {
                at_ms: time * 1000,
                high: cell(&daily.temperature_2m_max, index)?,
                low: cell(&daily.temperature_2m_min, index)?,
                sky: Sky::of_day(cell(&daily.weather_code, index)?, rain_chance),
                rain_chance,
            })
        });
        Forecast {
            place,
            time_zone: timezone,
            unit,
            updated_at_ms,
            now: CurrentWeather {
                temperature: current.temperature_2m,
                feels_like: current.apparent_temperature,
                sky: Sky::from_code(current.weather_code),
                daylight: current.is_day != 0,
                humidity: current.relative_humidity_2m,
                wind: current.wind_speed_10m,
            },
            hours: hours.collect(),
            days: days.collect(),
        }
    }
}

#[derive(Deserialize)]
struct RawPlaces {
    /// Absent when nothing was found.
    #[serde(default)]
    results: Vec<RawPlace>,
}

#[derive(Deserialize)]
struct RawPlace {
    name: String,
    latitude: f64,
    longitude: f64,
    #[serde(default)]
    admin1: Option<String>,
    #[serde(default)]
    country: Option<String>,
}

impl From<RawPlace> for WeatherPlace {
    fn from(raw: RawPlace) -> Self {
        // "Paris, Paris" says nothing more than "Paris".
        let region = [raw.admin1, raw.country].into_iter().flatten().filter(|part| *part != raw.name);
        let region = region.collect::<Vec<_>>().join(", ");
        Self { name: raw.name, region, latitude: raw.latitude, longitude: raw.longitude }
    }
}

struct Kept {
    place: WeatherPlace,
    unit: TemperatureUnit,
    read_at: Instant,
    forecast: Forecast,
}

/// The last forecast. The lock is held while one is fetched, so several
/// screens asking together make a single request.
#[derive(Default)]
pub struct WeatherService(tauri::async_runtime::Mutex<Option<Kept>>);

async fn fetch<T: serde::de::DeserializeOwned>(url: &str, query: &[(&str, String)]) -> Result<T, String> {
    read_json(client()?.get(url).query(query)).await
}

/// Cities of that name, in the app's language.
pub async fn search_places(query: &str, language: &str) -> Result<Vec<WeatherPlace>, String> {
    let name: String = query.trim().chars().take(MAX_QUERY_LENGTH).collect();
    // Open-Meteo answers nothing under two letters.
    if name.chars().count() < 2 {
        return Ok(Vec::new());
    }
    let parameters = [("name", name), ("count", MAX_PLACES.to_string()), ("language", language.to_string())];
    let found: RawPlaces = fetch(PLACES_URL, &parameters).await?;
    Ok(found.results.into_iter().map(WeatherPlace::from).collect())
}

fn forecast_query(place: &WeatherPlace, unit: TemperatureUnit) -> Vec<(&'static str, String)> {
    let temperature_unit = match unit {
        TemperatureUnit::Celsius => "celsius",
        TemperatureUnit::Fahrenheit => "fahrenheit",
    };
    let current = "temperature_2m,apparent_temperature,weather_code,is_day,relative_humidity_2m,wind_speed_10m";
    let daily = "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max";
    vec![
        // A hundredth of a degree is about a kilometre: enough for a city.
        ("latitude", format!("{:.2}", place.latitude)),
        ("longitude", format!("{:.2}", place.longitude)),
        ("current", current.to_string()),
        ("hourly", "temperature_2m,weather_code,is_day".to_string()),
        ("daily", daily.to_string()),
        ("forecast_hours", HOURS.to_string()),
        ("forecast_days", DAYS.to_string()),
        ("temperature_unit", temperature_unit.to_string()),
        ("timezone", "auto".to_string()),
        ("timeformat", "unixtime".to_string()),
    ]
}

/// The forecast of the place in the settings; None until one is chosen.
pub async fn forecast(app: &AppHandle) -> Result<Option<Forecast>, String> {
    let wanted = app.state::<SettingsStore>().read(|settings| settings.desktop.weather.clone());
    let Some(place) = wanted.place.filter(WeatherPlace::is_on_earth) else {
        return Ok(None);
    };
    let unit = wanted.unit;
    let service = app.state::<WeatherService>();
    let mut kept = service.0.lock().await;
    let same = kept.as_ref().filter(|kept| kept.place == place && kept.unit == unit);
    if let Some(recent) = same.filter(|kept| kept.read_at.elapsed() < FRESH_FOR) {
        return Ok(Some(recent.forecast.clone()));
    }
    match fetch::<RawForecast>(FORECAST_URL, &forecast_query(&place, unit)).await {
        Ok(raw) => {
            let now_ms = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |now| now.as_millis() as u64);
            let forecast = raw.into_forecast(place.name.clone(), unit, now_ms);
            *kept = Some(Kept { place, unit, read_at: Instant::now(), forecast: forecast.clone() });
            Ok(Some(forecast))
        }
        Err(error) => {
            log::warn!("Cannot read the weather: {error}");
            match same.filter(|kept| kept.read_at.elapsed() < KEPT_FOR) {
                Some(older) => Ok(Some(older.forecast.clone())),
                None => Err(error),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = r#"{
        "timezone": "Europe/Paris",
        "current": {"time": 1797465600, "temperature_2m": 11.3, "apparent_temperature": 7.9, "weather_code": 1,
            "is_day": 0, "relative_humidity_2m": 73, "wind_speed_10m": 17.1},
        "hourly": {"time": [1797465600, 1797469200, 1797472800], "temperature_2m": [11.3, 11.2, null],
            "weather_code": [1, 61, 2], "is_day": [0, 1, 1]},
        "daily": {"time": [1797462000, 1797548400], "weather_code": [61, 80], "temperature_2m_max": [15.0, 13.6],
            "temperature_2m_min": [7.9, 7.7], "precipitation_probability_max": [80, null]}
    }"#;

    #[test]
    fn a_forecast_reads_and_skips_what_is_missing() {
        let raw: RawForecast = serde_json::from_str(SAMPLE).expect("reads");
        let forecast = raw.into_forecast("Lyon".to_string(), TemperatureUnit::Celsius, 5);
        assert_eq!((forecast.now.sky, forecast.now.daylight), (Sky::Clear, false));
        assert_eq!(forecast.hours.len(), 2, "the hour without a temperature is left out");
        assert_eq!((forecast.hours[1].sky, forecast.hours[1].daylight), (Sky::Rain, true));
        assert_eq!(forecast.days[0].at_ms, 1_797_462_000_000);
        let chances: Vec<Option<f64>> = forecast.days.iter().map(|day| day.rain_chance).collect();
        assert_eq!(chances, [Some(80.0), None]);
    }

    #[test]
    fn every_code_has_a_sky() {
        let expected = [
            (0, Sky::Clear),
            (2, Sky::PartlyCloudy),
            (3, Sky::Cloudy),
            (48, Sky::Fog),
            (55, Sky::Drizzle),
            (66, Sky::Rain),
            (82, Sky::Rain),
            (77, Sky::Snow),
            (86, Sky::Snow),
            (99, Sky::Storm),
            (200, Sky::Cloudy),
        ];
        for (code, sky) in expected {
            assert_eq!(Sky::from_code(code), sky, "code {code}");
        }
    }

    #[test]
    fn an_unlikely_drop_does_not_make_a_rainy_day() {
        assert_eq!(Sky::of_day(61, Some(5.0)), Sky::PartlyCloudy);
        assert_eq!(Sky::of_day(61, Some(80.0)), Sky::Rain);
        assert_eq!(Sky::of_day(61, None), Sky::Rain);
        assert_eq!(Sky::of_day(95, Some(5.0)), Sky::Storm, "a storm is worth knowing about");
    }

    #[test]
    fn a_place_says_where_it_is_once() {
        let raw: RawPlaces = serde_json::from_str(
            r#"{"results":[{"name":"Paris","latitude":48.85,"longitude":2.35,"admin1":"Paris","country":"France"}]}"#,
        )
        .expect("reads");
        let place = raw.results.into_iter().next().map(WeatherPlace::from).expect("found");
        assert_eq!((place.name.as_str(), place.region.as_str()), ("Paris", "France"));
        let none: RawPlaces = serde_json::from_str(r#"{"generationtime_ms":0.5}"#).expect("reads");
        assert!(none.results.is_empty());
    }

    #[test]
    fn only_rounded_coordinates_are_sent() {
        let place =
            WeatherPlace { name: "Lyon".into(), region: "France".into(), latitude: 45.74906, longitude: 4.84789 };
        let query = forecast_query(&place, TemperatureUnit::Fahrenheit);
        assert!(query.contains(&("latitude", "45.75".to_string())));
        assert!(query.contains(&("temperature_unit", "fahrenheit".to_string())));
        assert!(!query.iter().any(|(_, value)| value.contains("Lyon")));
    }

    /// Run by hand: asks the real service about a fixed city.
    #[test]
    #[ignore = "needs the network"]
    fn the_service_answers() {
        tauri::async_runtime::block_on(async {
            let places = search_places("Lyon", "fr").await.expect("places");
            let place = places.first().expect("found");
            let query = forecast_query(place, TemperatureUnit::Celsius);
            let raw: RawForecast = fetch(FORECAST_URL, &query).await.expect("forecast");
            let forecast = raw.into_forecast(place.name.clone(), TemperatureUnit::Celsius, 0);
            println!("{forecast:?}");
            assert_eq!((forecast.hours.len(), forecast.days.len()), (HOURS, DAYS));
        });
    }
}
