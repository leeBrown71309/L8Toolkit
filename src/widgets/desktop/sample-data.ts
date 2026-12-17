/** What the gallery shows of the music and the lyrics when nothing plays, or nothing was looked up. */
import type { Translate } from "../../i18n/i18n-context";
import type { NowPlaying } from "../../shared/types";
import type { WidgetData } from "./use-readings";

/** A sunset of plain shapes: no real cover. */
const SAMPLE_COVER = `data:image/svg+xml,${encodeURIComponent(
  [
    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><defs>',
    '<linearGradient id="s" x2="0" y2="1"><stop stop-color="#2b2350"/><stop offset=".5" stop-color="#c2527a"/>',
    '<stop offset=".78" stop-color="#ffb25e"/></linearGradient></defs><rect width="300" height="300" fill="url(#s)"/>',
    '<circle cx="196" cy="168" r="40" fill="#ffe2a6"/><path d="M0 236 70 176l52 44 66-66 112 84v62H0z" fill="#4a2a55"/>',
    '<path d="M0 270l92-48 80 36 72-30 56 26v46H0z" fill="#23163a"/></svg>',
  ].join(""),
)}`;

const LINE_EVERY_MS = 4000;
/** The line the sample stands at. */
const SUNG = 2;

function sampleSong(t: Translate): NowPlaying {
  return {
    title: t("desktop.sample.title"),
    artist: t("desktop.sample.artist"),
    album: "",
    sourceName: t("desktop.kind.music"),
    sourceLaunchTarget: null,
    artwork: SAMPLE_COVER,
    playing: false,
    positionMs: SUNG * LINE_EVERY_MS,
    durationMs: 20_000,
    updatedAtMs: 0,
    canToggle: true,
    canNext: true,
    canPrevious: true,
    canSeek: true,
    shuffle: false,
    repeat: "off",
  };
}

/** The real song and its real lyrics when they are there, else made-up ones. */
export function withSamples(data: WidgetData, t: Translate): { music: WidgetData; lyrics: WidgetData } {
  const music = { ...data, media: data.media ?? sampleSong(t) };
  if (data.media && data.lyrics.state === "ready" && data.lyrics.synced) return { music, lyrics: data };
  const texts = [
    t("desktop.sample.line.1"),
    t("desktop.sample.line.2"),
    t("desktop.sample.line.3"),
    t("desktop.sample.line.4"),
    t("desktop.sample.line.5"),
  ];
  const lines = texts.map((text, index) => ({ atMs: index * LINE_EVERY_MS, text, words: [] }));
  return {
    music,
    lyrics: { ...data, media: sampleSong(t), lyrics: { state: "ready", synced: true, lines }, translation: null },
  };
}
