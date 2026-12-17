import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";

import { useI18n } from "../../../i18n/i18n-context";
import type { MessageKey } from "../../../i18n/messages/en";
import type { DesktopWidget, LyricLine, NowPlaying } from "../../../shared/types";
import { CoverArt } from "../../music/cover-art";
import { Equalizer } from "../../music/equalizer";
import { fontOf, type WidgetFont } from "../layout/fonts";
import { GAP, PITCH } from "../layout/grid";
import { fitText } from "../layout/lyrics";
import { cellsOf, designOf, showsPart } from "../layout/widget-kinds";
import { useCurrentLine, type LyricsReading } from "../use-lyrics";
import type { WidgetData } from "../use-readings";
import { Ambience } from "./ambience";
import { Heading, NothingPlaying, useGlowStyle } from "./music-view";
import { PlayButton, seekTo, SkipButton, Track } from "./playback";
import { SungText } from "./sung-text";

import "./lyrics.css";

/** Between two verses, when nobody sings. */
const PAUSE_SIGN = "♪";
/** Lines further from the sung one are out of sight: not worth a blur. */
const LAST_BLURRED = 7;
const MOST_BLURRED = 3;

/** How far a line is from the sung one, as the styles count it. */
function depthOf(distance: number): number | undefined {
  return distance === 0 || distance > LAST_BLURRED ? undefined : Math.min(MOST_BLURRED, distance);
}

interface LyricsViewProps {
  widget: DesktopWidget;
  data: WidgetData;
}

interface SongProps {
  widget: DesktopWidget;
  media: NowPlaying;
  reading: LyricsReading;
  /** One per line; null when not asked for, or not there yet. */
  translation: readonly string[] | null;
  font: WidgetFont;
  width: number;
  height: number;
}

export function LyricsView({ widget, data }: LyricsViewProps) {
  const { media, lyrics, translation } = data;
  const style = useGlowStyle(media);
  const design = designOf(widget);
  if (!media) return <NothingPlaying size={widget.size} slim={design.id === "strip"} />;
  const [columns, rows] = cellsOf(widget);
  const song: SongProps = {
    widget,
    media,
    reading: lyrics,
    translation: showsPart(widget, "translation") ? translation : null,
    font: fontOf(widget.font, design.font),
    width: columns * PITCH - GAP,
    height: rows * PITCH - GAP,
  };
  const faces: Record<string, (props: SongProps) => ReactNode> = { line: OneLine, player: Player, strip: Strip };
  const Face = faces[design.id] ?? Flow;
  return (
    <div
      className={`desk-playback desk-lyrics desk-lyrics--${design.id}`}
      data-size={widget.size}
      data-playing={media.playing}
      style={style}
    >
      <Face {...song} />
    </div>
  );
}

const STATES: Record<Exclude<LyricsReading["state"], "ready">, MessageKey> = {
  loading: "desktop.lyrics.loading",
  none: "desktop.lyrics.none",
  failed: "desktop.lyrics.failed",
  instrumental: "desktop.lyrics.instrumental",
};

function Cover({ media, iconSize }: { media: NowPlaying; iconSize: number }) {
  return (
    <div className="desk-song__cover">
      <div>
        <CoverArt src={media.artwork} iconSize={iconSize} />
      </div>
    </div>
  );
}

interface ScrollProps extends Omit<SongProps, "widget" | "width" | "height"> {
  size: number;
}

/** Every line, the one being sung in the middle. A press on a line goes there. */
function Scroll({ media, reading, translation, font, size }: ScrollProps) {
  const { t } = useI18n();
  const listRef = useRef<HTMLOListElement>(null);
  const lines: readonly LyricLine[] = reading.state === "ready" ? reading.lines : [];
  const synced = reading.state === "ready" && reading.synced;
  const current = useCurrentLine(media, lines, synced);

  // The list glides so that the sung line keeps its place.
  useLayoutEffect(() => {
    const list = listRef.current;
    const frame = list?.parentElement;
    if (!list || !frame || !synced) return;
    const line = list.children[Math.max(0, current)] as HTMLElement | undefined;
    if (!line) return;
    const middle = line.offsetTop + line.offsetHeight / 2;
    list.style.transform = `translateY(${Math.round(frame.clientHeight * 0.42 - middle)}px)`;
  }, [current, lines, synced, translation, font, size]);

  if (reading.state !== "ready") {
    return (
      <div className="desk-lyrics__state" data-state={reading.state}>
        {t(STATES[reading.state])}
      </div>
    );
  }
  const style = {
    fontFamily: font.family,
    fontSize: size,
    // Letters in a sentence need less ink than large digits.
    fontWeight: Math.min(700, font.weight),
  };
  return (
    <div className="desk-lyrics__frame" data-synced={synced || undefined}>
      <ol ref={listRef} style={style}>
        {lines.map((line, index) => {
          const { atMs, text } = line;
          const now = synced && index === current;
          const words =
            now && text ? (
              <SungText line={line} nextAtMs={lines[index + 1]?.atMs ?? null} media={media} />
            ) : (
              text || (synced ? PAUSE_SIGN : " ")
            );
          return (
            <li
              key={`${atMs}-${index}`}
              data-state={!synced ? "plain" : now ? "now" : index < current ? "past" : "coming"}
              data-depth={synced ? depthOf(Math.abs(index - current)) : undefined}
            >
              {synced && media.canSeek ? (
                <button type="button" onClick={() => seekTo(atMs)}>
                  {words}
                </button>
              ) : (
                <span>{words}</span>
              )}
              {text && translation?.[index] && <small>{translation[index]}</small>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** The lines scroll over the cover's color. */
function Flow({ widget, media, ...song }: SongProps) {
  return (
    <>
      <Ambience playing={media.playing} />
      <div className="desk-lyrics__head">
        <Cover media={media} iconSize={18} />
        <Heading media={media} />
        <PlayButton media={media} />
      </div>
      <Scroll media={media} {...song} size={widget.size === "huge" ? 26 : 21} />
    </>
  );
}

/** The player on the left, the lines on the right. */
function Player({ widget, media, ...song }: SongProps) {
  const huge = widget.size === "huge";
  return (
    <>
      <Ambience playing={media.playing} />
      <div className="desk-lyrics__player">
        <Cover media={media} iconSize={40} />
        <Heading media={media} />
        <Track media={media} look="line" />
        <div className="desk-song__controls">
          <SkipButton media={media} direction="previous" iconSize={huge ? 18 : 15} />
          <PlayButton media={media} iconSize={huge ? 18 : 15} />
          <SkipButton media={media} direction="next" iconSize={huge ? 18 : 15} />
        </div>
      </div>
      <Scroll media={media} {...song} size={huge ? 25 : 19} />
    </>
  );
}

/** What the single-line designs say: the sung line, or the song when there is none. */
function useSpokenLine({ media, reading, translation }: Pick<SongProps, "media" | "reading" | "translation">) {
  const { t } = useI18n();
  const synced = reading.state === "ready" && reading.synced;
  const lines = synced ? reading.lines : [];
  const index = useCurrentLine(media, lines, synced);
  const line = lines[index];
  if (line) {
    const text = line.text || PAUSE_SIGN;
    const nextAtMs = lines[index + 1]?.atMs ?? null;
    const shown: ReactNode = line.text ? <SungText line={line} nextAtMs={nextAtMs} media={media} /> : text;
    return { key: `${index}`, text, shown, under: translation?.[index] ?? "" };
  }
  const artist = media.artist || media.sourceName;
  // Before the first line, nothing is missing: the song introduces itself.
  if (synced) return { key: "title", text: media.title, shown: media.title, under: artist };
  const reason = t(reading.state === "ready" ? "desktop.lyrics.untimed" : STATES[reading.state]);
  return { key: "title", text: media.title, shown: media.title, under: reading.state === "loading" ? artist : reason };
}

/** Room under the line for its translation, per size. */
const UNDER_ROOM = { medium: 24, large: 32, huge: 48 };
const LARGEST = { medium: 34, large: 54, huge: 84 };

/** The sung line alone, as large as its length allows. */
function OneLine({ widget, media, reading, translation, font, width, height }: SongProps) {
  const { key, text, shown, under } = useSpokenLine({ media, reading, translation });
  const size = widget.size === "huge" ? "huge" : widget.size === "large" ? "large" : "medium";
  const box = { width: width - 28, height: height - 24 - (under ? UNDER_ROOM[size] : 0) };
  const style: CSSProperties = {
    fontFamily: font.family,
    fontSize: fitText(text, font, box, { smallest: 15, largest: LARGEST[size] }),
    fontWeight: Math.min(800, font.weight),
  };
  return (
    <div key={key} className="desk-lyrics__line">
      <p style={style}>{shown}</p>
      {under && <small>{under}</small>}
    </div>
  );
}

/** One row: the cover, the sung line, the play key. */
function Strip({ media, reading, translation, font, width }: SongProps) {
  const { key, text, shown, under } = useSpokenLine({ media, reading, translation });
  const box = { width: width - 158, height: under ? 24 : 44 };
  const style: CSSProperties = {
    fontFamily: font.family,
    fontSize: fitText(text, font, box, { smallest: 12.5, largest: 19 }),
    fontWeight: Math.min(700, font.weight),
  };
  return (
    <>
      <Cover media={media} iconSize={20} />
      <div key={key} className="desk-lyrics__line">
        <p style={style}>{shown}</p>
        {under && <small>{under}</small>}
      </div>
      <Equalizer playing={media.playing} />
      <PlayButton media={media} />
    </>
  );
}
