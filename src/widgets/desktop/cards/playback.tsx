/** What the music and the lyrics cards control the player with. */
import {
  Pause,
  Play,
  Repeat,
  RepeatOnce,
  Shuffle,
  SkipBack,
  SkipForward,
  type IconWeight,
} from "@phosphor-icons/react";
import { useMemo, type CSSProperties } from "react";

import { useI18n } from "../../../i18n/i18n-context";
import { backend } from "../../../shared/backend";
import type { NowPlaying, PlaybackRequest, RepeatMode } from "../../../shared/types";
import { formatDuration } from "../../music/use-now-playing";
import { useSeek } from "../../music/use-seek";
import { waveformBars, waveformPath } from "../layout/waveform";

import "../../music/music-panel.css";
import "../../shared/transport-button.css";
import "./playback.css";

export function send(request: PlaybackRequest): void {
  backend.mediaCommand(request).catch((error: unknown) => console.error("The player refused the command", error));
}

export const seekTo = (positionMs: number) => send({ type: "seek", positionMs });

interface ButtonProps {
  media: NowPlaying;
  iconSize?: number;
}

export function PlayButton({ media, iconSize = 15 }: ButtonProps) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className="transport-button transport-button--primary desk-play"
      aria-label={media.playing ? t("music.pause") : t("music.play")}
      disabled={!media.canToggle}
      onClick={() => send({ type: "togglePlayPause" })}
    >
      {/* Both icons stay mounted so the swap can cross-fade. */}
      <Pause className="transport-button__icon" data-visible={media.playing} size={iconSize} weight="fill" />
      <Play className="transport-button__icon" data-visible={!media.playing} size={iconSize} weight="fill" />
    </button>
  );
}

export function SkipButton({ media, direction, iconSize = 15 }: ButtonProps & { direction: "previous" | "next" }) {
  const { t } = useI18n();
  const Icon = direction === "next" ? SkipForward : SkipBack;
  return (
    <button
      type="button"
      className="transport-button"
      aria-label={t(direction === "next" ? "music.next" : "music.previous")}
      disabled={direction === "next" ? !media.canNext : !media.canPrevious}
      onClick={() => send({ type: direction })}
    >
      <Icon size={iconSize} weight="fill" />
    </button>
  );
}

const switchWeight = (on: boolean): IconWeight => (on ? "bold" : "regular");

/** Absent when the player has nothing to shuffle. */
export function ShuffleButton({ media, iconSize = 15 }: ButtonProps) {
  const { t } = useI18n();
  const { shuffle } = media;
  if (shuffle === null) return null;
  return (
    <button
      type="button"
      className="transport-button desk-switch"
      aria-label={t("music.shuffle")}
      aria-pressed={shuffle}
      onClick={() => send({ type: "setShuffle", active: !shuffle })}
    >
      <Shuffle size={iconSize} weight={switchWeight(shuffle)} />
    </button>
  );
}

const NEXT_REPEAT: Record<RepeatMode, RepeatMode> = { off: "list", list: "track", track: "off" };

/** Absent when the player cannot repeat. */
export function RepeatButton({ media, iconSize = 15 }: ButtonProps) {
  const { t } = useI18n();
  const { repeat } = media;
  if (repeat === null) return null;
  const Icon = repeat === "track" ? RepeatOnce : Repeat;
  return (
    <button
      type="button"
      className="transport-button desk-switch"
      aria-label={t(`music.repeat.${repeat}`)}
      aria-pressed={repeat !== "off"}
      onClick={() => send({ type: "setRepeat", mode: NEXT_REPEAT[repeat] })}
    >
      <Icon size={iconSize} weight={switchWeight(repeat !== "off")} />
    </button>
  );
}

interface TrackProps {
  media: NowPlaying;
  /** "line": thin, for small cards; "groove": thick, with a knob. */
  look: "line" | "groove";
  times?: "both" | "remaining" | "none";
}

const shareOf = (position: number, duration: number) => (duration > 0 ? Math.min(1, position / duration) : 0);

/** A straight progress line. A live stream has no end: there is nothing to draw. */
export function Track({ media, look, times = "none" }: TrackProps) {
  const { trackRef, sliderProps, shownPosition, dragging } = useSeek(media, seekTo);
  if (media.durationMs <= 0) return null;
  const style = { "--share": shareOf(shownPosition, media.durationMs) } as CSSProperties;
  return (
    <div className="desk-track" data-look={look} data-seekable={media.canSeek} data-dragging={dragging} style={style}>
      {times !== "none" && (
        <div className="desk-track__times">
          <span>{formatDuration(shownPosition)}</span>
          <span>
            {times === "remaining"
              ? `-${formatDuration(media.durationMs - shownPosition)}`
              : formatDuration(media.durationMs)}
          </span>
        </div>
      )}
      <div ref={trackRef} className="desk-track__hit" {...sliderProps}>
        <div className="desk-track__line">
          <i />
        </div>
        {look === "groove" && <span className="desk-track__knob" />}
      </div>
    </div>
  );
}

const BAR_STEP = 5;

interface WaveformProps {
  media: NowPlaying;
  width: number;
  height: number;
  times?: boolean;
}

/** The track as a sound wave, lit up to where it is. */
export function Waveform({ media, width, height, times = false }: WaveformProps) {
  const { trackRef, sliderProps, shownPosition } = useSeek(media, seekTo);
  const track = `${media.title}|${media.artist}`;
  const path = useMemo(
    () => waveformPath(waveformBars(track, Math.floor(width / BAR_STEP)), BAR_STEP, height - 3),
    [track, width, height],
  );
  if (media.durationMs <= 0) return null;
  const share = shareOf(shownPosition, media.durationMs);
  const style = { width, "--share": share } as CSSProperties;
  return (
    <div className="desk-waveform" data-seekable={media.canSeek} style={style}>
      <div ref={trackRef} className="desk-waveform__hit" {...sliderProps}>
        <svg width={width} height={height} viewBox={`0 -1.5 ${width} ${height}`} aria-hidden="true">
          <path className="desk-waveform__all" d={path} />
        </svg>
        <svg
          width={width}
          height={height}
          viewBox={`0 -1.5 ${width} ${height}`}
          aria-hidden="true"
          style={{ clipPath: `inset(0 ${(1 - share) * 100}% 0 0)` }}
        >
          <path className="desk-waveform__played" d={path} />
        </svg>
      </div>
      {times && (
        <div className="desk-track__times">
          <span>{formatDuration(shownPosition)}</span>
          <span>{formatDuration(media.durationMs)}</span>
        </div>
      )}
    </div>
  );
}
