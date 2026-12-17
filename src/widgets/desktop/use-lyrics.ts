import { useEffect, useState } from "react";

import { backend } from "../../shared/backend";
import type { LyricLine, NowPlaying } from "../../shared/types";
import { currentPositionMs } from "../music/use-now-playing";
import { lineAt, untilNextLine } from "./layout/lyrics";

/** Players publish a title, then its length, then its album: asked once all that has settled. */
const SETTLE_MS = 700;

export type LyricsReading =
  | { state: "loading" | "none" | "failed" | "instrumental" }
  | { state: "ready"; synced: boolean; lines: readonly LyricLine[] };

const LOADING: LyricsReading = { state: "loading" };

/** The lyrics of what plays. Nothing is asked until `active`: the title goes to a lyrics service. */
export function useLyrics(media: NowPlaying | null, active: boolean): LyricsReading {
  const [found, setFound] = useState<{ song: string; reading: LyricsReading } | null>(null);
  const song = media ? JSON.stringify([media.title, media.artist]) : "";
  const query = media
    ? JSON.stringify({
        title: media.title,
        artist: media.artist,
        album: media.album,
        // To the second: players correct a length by a few milliseconds.
        durationMs: Math.round(media.durationMs / 1000) * 1000,
      })
    : "";
  useEffect(() => {
    if (!active || !query) return;
    let alive = true;
    const answer = (reading: LyricsReading) => {
      if (alive) setFound({ song, reading });
    };
    const timer = window.setTimeout(() => {
      backend
        .lyricsFor(JSON.parse(query))
        .then((lyrics) => {
          if (!lyrics) return answer({ state: "none" });
          if (lyrics.instrumental) return answer({ state: "instrumental" });
          answer({ state: "ready", synced: lyrics.synced, lines: lyrics.lines });
        })
        .catch((error: unknown) => {
          console.error("Cannot find the lyrics", error);
          answer({ state: "failed" });
        });
    }, SETTLE_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [active, query, song]);
  // Never the lines of the song before.
  return found && found.song === song ? found.reading : LOADING;
}

/** The same lines in `language`; null until they come, when they already are, or when not wanted. */
export function useTranslation(reading: LyricsReading, wanted: boolean, language: string): readonly string[] | null {
  const lines = reading.state === "ready" ? reading.lines : null;
  const [translated, setTranslated] = useState<{ of: readonly LyricLine[]; lines: string[] } | null>(null);
  useEffect(() => {
    if (!wanted || !lines || !language) return;
    let alive = true;
    backend
      .lyricsTranslate(
        lines.map(({ text }) => text),
        language,
      )
      .then((answer) => {
        if (alive) setTranslated(answer && { of: lines, lines: answer });
      })
      .catch((error: unknown) => console.error("Cannot translate the lyrics", error));
    return () => {
      alive = false;
    };
  }, [wanted, lines, language]);
  return wanted && translated && translated.of === lines ? translated.lines : null;
}

/** The index of the line being sung, refreshed exactly when it changes; -1 before the first one. */
export function useCurrentLine(media: NowPlaying, lines: readonly LyricLine[], synced: boolean): number {
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!synced || !media.playing) return;
    let timer = 0;
    const wait = () => {
      const delay = untilNextLine(lines, currentPositionMs(media));
      if (delay === null) return;
      // A little late rather than early: the line must have changed.
      timer = window.setTimeout(() => {
        redraw((count) => count + 1);
        wait();
      }, delay + 12);
    };
    wait();
    return () => window.clearTimeout(timer);
  }, [media, lines, synced]);
  // Read while drawing: a seek or another song is followed at once.
  return synced ? lineAt(lines, currentPositionMs(media)) : -1;
}
