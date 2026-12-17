import type { Lyrics, TrackQuery } from "./types";

/**
 * Lyrics for the browser preview, written for it: no real song. `?lyrics=none`,
 * `failed`, `instrumental` or `plain` (without timing) show the other answers.
 */
const LINES: readonly [english: string, french: string][] = [
  ["The kettle hums a morning tune", "La bouilloire fredonne un air du matin"],
  ["A bus goes by, a little late", "Un bus passe, un peu en retard"],
  ["I count the windows one by one", "Je compte les fenêtres une par une"],
  ["And leave the door ajar", "Et je laisse la porte entrouverte"],
  ["", ""],
  ["The rooftops keep the sun for me until the evening comes around", "Les toits me gardent le soleil jusqu'au soir"],
  ["Paper boats along the gutter", "Des bateaux en papier dans le caniveau"],
  ["Nobody asks them where they go", "Personne ne leur demande où ils vont"],
  ["Slow down", "Ralentis"],
  ["The street is longer when you run", "La rue est plus longue quand on court"],
  ["And every lamp is learning how to say your name", "Et chaque lampe apprend à dire ton nom"],
];

const LINE_EVERY_MS = 3600;
const FIRST_AT_MS = 4000;
const REPEATS = 6;

export async function previewLyrics(track: TrackQuery): Promise<Lyrics | null> {
  console.info("[preview] lyrics of", track.title);
  const wanted = new URLSearchParams(location.search).get("lyrics");
  if (wanted === "none") return null;
  if (wanted === "failed") throw new Error("The preview has no network");
  const synced = wanted !== "plain";
  const lines = Array.from({ length: LINES.length * REPEATS }, (_, index) => ({
    atMs: synced ? FIRST_AT_MS + index * LINE_EVERY_MS : 0,
    text: LINES[index % LINES.length]?.[0] ?? "",
    // As for most songs: only the line is timed.
    words: [],
  }));
  return { synced, instrumental: wanted === "instrumental", lines };
}

export async function previewTranslation(lines: string[], language: string): Promise<string[] | null> {
  if (language === "en") return null;
  const known = new Map(LINES);
  return lines.map((line) => known.get(line) ?? line);
}
