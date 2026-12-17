import { AbsoluteFill, Sequence } from "remotion";
import { BAR } from "../beat";
import { Flash } from "../components/backdrops";
import { Caption } from "../components/caption";
import { ClipShot, frameOfClip } from "../components/clip-shot";
import { Cue } from "../components/cue";

/** The notch sits at the top of the frame: the camera comes closer to it. */
const NOTCH_CAMERA = { zoom: 1.35, focus: [50, 0] as const };
const CAPTION_PLACE = { left: 130, bottom: 130 };

const SEARCH = { from: 0.65, rate: 1.15 };

/** The notch opens on the first beat; a search fills in, then a sum. */
export const NotchSearchScene: React.FC<{ duration: number }> = ({ duration }) => {
  const at = (second: number) => frameOfClip(second, SEARCH.from, SEARCH.rate);
  const sumAt = at(3.72);
  return (
    <AbsoluteFill>
      {/* Its results make the notch taller than the other modes: the camera stays further. */}
      <ClipShot clip="notch-search" {...SEARCH} zoom={1.12} focus={NOTCH_CAMERA.focus} duration={duration} push={0.04} />
      <Caption eyebrow="The notch" lines={["Search anything."]} at={8} leaveAt={sumAt - 6} style={CAPTION_PLACE} />
      <Caption eyebrow="The notch" lines={["Even the math."]} at={sumAt + 2} style={CAPTION_PLACE} />
      <Flash />
      {[1.843, 2.003, 2.163, 3.72, 3.86, 4.0, 4.14].map((second) => (
        <Cue key={second} at={at(second)} sound="tick" volume={0.7} />
      ))}
    </AbsoluteFill>
  );
};

interface Mode {
  from: number;
  rate: number;
  /** Frames on screen: a bar, a bar and a half for the carousel. */
  duration: number;
  lines: readonly string[];
  /** Seconds of the clip a button is clicked at. */
  clicks: readonly number[];
}

/** The notch reshapes itself from one mode to the next; the Recents' cards slide by. */
const MODES: readonly Mode[] = [
  { from: 1.75, rate: 1.25, duration: BAR, lines: ["Now playing."], clicks: [2.34] },
  { from: 5.05, rate: 2, duration: BAR, lines: ["A focus timer."], clicks: [5.28, 6.42, 7.26] },
  {
    from: 10.15,
    rate: 1.3,
    duration: 1.5 * BAR,
    lines: ["Recent files", "and screenshots."],
    clicks: [10.34, 11.8, 12.32, 12.84, 13.36],
  },
  { from: 14.85, rate: 1.2, duration: 1.5 * BAR, lines: ["Brightness of", "every screen."], clicks: [15.12] },
];

export const NOTCH_MODES_DURATION = MODES.reduce((total, mode) => total + mode.duration, 0);

export const NotchModesScene: React.FC = () => {
  let start = 0;
  return (
    <AbsoluteFill>
      {MODES.map((mode) => {
        const from = start;
        start += mode.duration;
        return (
          <Sequence key={mode.from} from={from} durationInFrames={mode.duration} name={mode.lines.join(" ")}>
            <ClipShot clip="notch-modes" from={mode.from} rate={mode.rate} {...NOTCH_CAMERA} duration={mode.duration} />
            <Caption eyebrow="The notch" lines={mode.lines} at={2} style={CAPTION_PLACE} />
            {mode.clicks.map((second) => (
              <Cue key={second} at={frameOfClip(second, mode.from, mode.rate)} sound="tick" />
            ))}
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};

const ACCENT = { from: 0.55, rate: 1.5 };

/** Quick Accent: hold a letter, its accents line up in the notch. */
export const AccentScene: React.FC<{ duration: number }> = ({ duration }) => {
  const at = (second: number) => frameOfClip(second, ACCENT.from, ACCENT.rate);
  return (
    <AbsoluteFill>
      <ClipShot clip="accent" {...ACCENT} zoom={1.7} focus={[50, 0]} duration={duration} />
      <Caption eyebrow="Quick Accent" lines={["Hold a letter.", "Pick its accent."]} at={2} style={CAPTION_PLACE} />
      <Cue at={at(0.64)} sound="pop" volume={0.7} />
      {[1.335, 1.715, 2.095].map((second) => (
        <Cue key={second} at={at(second)} sound="tick" />
      ))}
    </AbsoluteFill>
  );
};

const BRIGHTNESS = { from: 0.55, rate: 1.3 };

/** The brightness keys show their own bar in the notch. */
export const BrightnessScene: React.FC<{ duration: number }> = ({ duration }) => {
  const at = (second: number) => frameOfClip(second, BRIGHTNESS.from, BRIGHTNESS.rate);
  return (
    <AbsoluteFill>
      <ClipShot clip="brightness" {...BRIGHTNESS} zoom={1.7} focus={[50, 0]} duration={duration} />
      <Caption eyebrow="Brightness keys" lines={["A bar of its own,", "in the notch."]} at={2} style={CAPTION_PLACE} />
      {[0.64, 0.9, 1.16, 1.42, 1.68].map((second) => (
        <Cue key={second} at={at(second)} sound="tick" volume={0.6} />
      ))}
    </AbsoluteFill>
  );
};

