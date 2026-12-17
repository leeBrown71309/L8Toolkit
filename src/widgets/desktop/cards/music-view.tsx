import { ArrowCounterClockwise, MusicNotesSimple } from "@phosphor-icons/react";
import type { CSSProperties, ReactNode } from "react";

import { useI18n } from "../../../i18n/i18n-context";
import type { NowPlaying, WidgetSize } from "../../../shared/types";
import { useArtworkGlow } from "../../music/artwork-glow";
import { CoverArt } from "../../music/cover-art";
import { Equalizer } from "../../music/equalizer";
import { ProgressBar } from "../../music/progress-bar";
import { Ambience } from "./ambience";
import { AppIcon } from "./group-view";
import { PlayButton, RepeatButton, seekTo, ShuffleButton, SkipButton, Track, Waveform } from "./playback";

import "../../music/now-playing-live.css";
import "./music.css";

interface MusicViewProps {
  size: WidgetSize;
  design: string;
  media: NowPlaying | null;
}

interface FaceProps {
  size: WidgetSize;
  media: NowPlaying;
}

/** The cover's color, for everything that is lit in the card. */
export function useGlowStyle(media: NowPlaying | null): CSSProperties | undefined {
  const glow = useArtworkGlow(media?.artwork ?? null, media !== null);
  return glow ? ({ "--media-glow": glow } as CSSProperties) : undefined;
}

export function MusicView({ size, design, media }: MusicViewProps) {
  const style = useGlowStyle(media);
  if (!media) return <NothingPlaying size={size} slim={design === "bar"} />;
  const faces: Record<string, (props: FaceProps) => ReactNode> = { photo: Photo, disc: Disc, glass: Glass, bar: Bar };
  const Face = faces[design] ?? Card;
  // The photo and the glass have their own light; the small sizes have no room for one.
  const hasAmbience = size !== "small" && (Face === Card || Face === Disc);
  return (
    <div
      className={`desk-playback desk-song desk-song--${design}`}
      data-size={size}
      data-playing={media.playing}
      style={style}
    >
      {hasAmbience && <Ambience playing={media.playing} />}
      <Face size={size} media={media} />
    </div>
  );
}

export function NothingPlaying({ size, slim }: { size: WidgetSize; slim: boolean }) {
  const { t } = useI18n();
  return (
    <div className="desk-music-empty" data-size={size} data-slim={slim || undefined}>
      <MusicNotesSimple size={size === "large" && !slim ? 30 : 22} weight="fill" />
      <span className="desk-music-empty__title">{t("desktop.music.empty")}</span>
      {size !== "small" && !slim && <span className="desk-music-empty__hint">{t("desktop.music.empty.hint")}</span>}
    </div>
  );
}

export function Heading({ media, album = false }: { media: NowPlaying; album?: boolean }) {
  const artist = media.artist || media.sourceName;
  // A single has its title for album: once is enough.
  const withAlbum = album && media.album && media.album !== media.title;
  return (
    <div className="desk-song__text">
      <div className="desk-song__title">{media.title}</div>
      <div className="desk-song__artist">{withAlbum ? `${artist} • ${media.album}` : artist}</div>
    </div>
  );
}

function Controls({ media, iconSize, children }: { media: NowPlaying; iconSize?: number; children?: ReactNode }) {
  return (
    <div className="desk-song__controls">
      {children}
      <SkipButton media={media} direction="previous" iconSize={iconSize} />
      <PlayButton media={media} iconSize={iconSize} />
      <SkipButton media={media} direction="next" iconSize={iconSize} />
    </div>
  );
}

/** Room the sound wave has in each size (music.css). */
const WAVES = { small: { width: 115, height: 16 }, medium: { width: 140, height: 24 }, large: { width: 215, height: 38 } };

/** The cover in its own light, the track as a sound wave. */
function Card({ size, media }: FaceProps) {
  const { t } = useI18n();
  const cover = (
    <div className="desk-song__cover">
      <div>
        <CoverArt src={media.artwork} iconSize={size === "large" ? 56 : 30} />
      </div>
    </div>
  );
  if (size === "small") {
    return (
      <>
        <div className="desk-song__row">
          {cover}
          <PlayButton media={media} iconSize={16} />
        </div>
        <Heading media={media} />
        <Waveform media={media} {...WAVES.small} />
      </>
    );
  }
  if (size === "medium") {
    return (
      <>
        {cover}
        <div className="desk-song__side">
          <Heading media={media} />
          <Waveform media={media} {...WAVES.medium} />
          <Controls media={media} />
        </div>
      </>
    );
  }
  return (
    <>
      {cover}
      <div className="desk-song__side">
        <div className="desk-song__state">
          {t(media.playing ? "desktop.music.playing" : "desktop.music.paused")}
          <Equalizer playing={media.playing} />
        </div>
        <Heading media={media} album />
        <Waveform media={media} {...WAVES.large} times />
        <div className="desk-song__controls desk-song__controls--wide">
          <ShuffleButton media={media} iconSize={17} />
          <SkipButton media={media} direction="previous" iconSize={18} />
          <PlayButton media={media} iconSize={20} />
          <SkipButton media={media} direction="next" iconSize={18} />
          <RepeatButton media={media} iconSize={17} />
        </div>
      </div>
    </>
  );
}

/** The cover is the card. */
function Photo({ size, media }: FaceProps) {
  const small = size === "small";
  return (
    <>
      <div className="desk-song__full">
        <CoverArt src={media.artwork} iconSize={small ? 34 : 60} />
      </div>
      <div className="desk-song__source">
        {media.sourceLaunchTarget && (
          <AppIcon item={{ name: media.sourceName, target: media.sourceLaunchTarget }} />
        )}
        {!small && <span>{media.sourceName}</span>}
      </div>
      <div className="desk-song__foot">
        <div className="desk-song__row">
          <Heading media={media} />
          <PlayButton media={media} iconSize={small ? 14 : 17} />
        </div>
        {!small && (
          <div className="desk-song__line">
            <SkipButton media={media} direction="previous" iconSize={16} />
            <ProgressBar media={media} onSeek={seekTo} bare />
            <SkipButton media={media} direction="next" iconSize={16} />
            <ShuffleButton media={media} iconSize={16} />
          </div>
        )}
      </div>
    </>
  );
}

/** A record with the cover printed on it, half out of the card. It turns while it plays. */
function Disc({ size, media }: FaceProps) {
  return (
    <>
      <div className="desk-disc">
        <div className="desk-disc__turn">
          <CoverArt src={media.artwork} iconSize={44} />
        </div>
        <i className="desk-disc__shine" />
        <i className="desk-disc__hub" />
      </div>
      <div className="desk-disc__keys">
        <Controls media={media} />
      </div>
      <div className="desk-song__foot">
        {size !== "small" && <Equalizer playing={media.playing} />}
        <div className="desk-song__artist">{media.artist || media.sourceName}</div>
        <div className="desk-song__title">{media.title}</div>
        <Track media={media} look="line" times={size === "small" ? "none" : "both"} />
      </div>
    </>
  );
}

/** A pane of glass on the wallpaper. */
function Glass({ size, media }: FaceProps) {
  const { t } = useI18n();
  const small = size === "small";
  const head = (
    <div className="desk-song__row">
      <div className="desk-song__cover">
        <div>
          <CoverArt src={media.artwork} iconSize={22} />
        </div>
      </div>
      {small ? <PlayButton media={media} iconSize={17} /> : <Heading media={media} />}
    </div>
  );
  if (small) {
    return (
      <>
        {head}
        <Heading media={media} />
        <Track media={media} look="groove" />
      </>
    );
  }
  const large = size === "large";
  return (
    <>
      {head}
      <Track media={media} look="groove" times="remaining" />
      <div className="desk-song__controls desk-song__controls--wide">
        {large && media.canSeek && (
          <button
            type="button"
            className="transport-button"
            aria-label={t("desktop.music.restart")}
            onClick={() => seekTo(0)}
          >
            <ArrowCounterClockwise size={19} weight="bold" />
          </button>
        )}
        <SkipButton media={media} direction="previous" iconSize={large ? 24 : 17} />
        <PlayButton media={media} iconSize={large ? 30 : 20} />
        <SkipButton media={media} direction="next" iconSize={large ? 24 : 17} />
        {large && <ShuffleButton media={media} iconSize={19} />}
      </div>
    </>
  );
}

/** One row: what plays, and its keys. */
function Bar({ size, media }: FaceProps) {
  return (
    <>
      <div className="desk-song__cover">
        <div>
          <CoverArt src={media.artwork} iconSize={20} />
        </div>
      </div>
      <Heading media={media} />
      {size === "large" && <Waveform media={media} width={130} height={26} />}
      <Controls media={media} />
    </>
  );
}
