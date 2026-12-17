import { AbsoluteFill, OffthreadVideo, Sequence, staticFile, useCurrentFrame } from "remotion";
import { BAR, beats } from "../beat";
import { Flash } from "../components/backdrops";
import { Caption } from "../components/caption";
import { ClipShot, frameOfClip } from "../components/clip-shot";
import { Cue } from "../components/cue";
import { LabelPill } from "../components/label-pill";
import { glide } from "../components/motion";
import { Wallpaper } from "../components/wallpaper";
import { FPS } from "../theme";

const DESK = { from: 1.15, rate: 1.2 };

/** The widgets come out of the notch onto the desktop, then fly back into it. */
export const DesktopScene: React.FC<{ duration: number }> = ({ duration }) => (
  <AbsoluteFill>
    <ClipShot clip="desktop" {...DESK} duration={duration} push={0.04} />
    <Caption
      eyebrow="Desktop widgets"
      lines={["Straight out", "of the notch."]}
      at={4}
      align="center"
      size={92}
      style={{ left: 0, right: 0, top: 400 }}
    />
    <Cue at={frameOfClip(1.27, DESK.from, DESK.rate)} sound="whoosh" volume={0.6} />
    <Cue at={frameOfClip(4.22, DESK.from, DESK.rate)} sound="whoosh" volume={0.6} />
  </AbsoluteFill>
);

interface Gallery {
  clip: string;
  from: number;
  rate: number;
  duration: number;
  label: string;
  note: string;
}

/** Every design of each kind, each coming in its own way (notch, edges, cascade, fade). */
const GALLERIES: readonly Gallery[] = [
  { clip: "widgets-clock", from: 3.0, rate: 1, duration: BAR, label: "Clocks", note: "7 designs" },
  { clip: "widgets-music", from: 3.25, rate: 1, duration: BAR, label: "Music", note: "5 designs" },
  { clip: "widgets-lyrics", from: 3.3, rate: 1, duration: BAR, label: "Lyrics", note: "synced to the song" },
  { clip: "widgets-calendar", from: 3.0, rate: 1.2, duration: beats(2), label: "Calendars", note: "5 designs" },
  { clip: "widgets-weather", from: 2.95, rate: 1.2, duration: beats(2), label: "Weather", note: "4 designs" },
  { clip: "widgets-system", from: 3.0, rate: 1.2, duration: beats(2), label: "System", note: "CPU · RAM · GPU" },
  { clip: "widgets-lyrics", from: 13.45, rate: 1, duration: beats(2), label: "Sing along", note: "word by word" },
];

export const GALLERIES_DURATION = GALLERIES.reduce((total, gallery) => total + gallery.duration, 0);

export const GalleriesScene: React.FC = () => {
  let start = 0;
  return (
    <AbsoluteFill>
      {GALLERIES.map((gallery) => {
        const from = start;
        start += gallery.duration;
        return (
          <Sequence key={`${gallery.clip}-${gallery.from}`} from={from} durationInFrames={gallery.duration} name={gallery.label}>
            <ClipShot clip={gallery.clip} from={gallery.from} rate={gallery.rate} duration={gallery.duration} push={0.04} />
            <LabelPill label={gallery.label} note={gallery.note} at={2} style={{ right: 70, bottom: 64 }} />
            <Cue at={0} sound="whoosh" volume={0.35} />
          </Sequence>
        );
      })}
      <Flash strength={0.5} />
    </AbsoluteFill>
  );
};

interface AddStep {
  from: number;
  rate: number;
  /** Seconds of the clip something is clicked or a key pressed at. */
  clicks: readonly number[];
}

/** The edit mode and its gallery, then browsing it, then the pick landing on the desktop. */
const ADD_STEPS: readonly AddStep[] = [
  { from: 3.25, rate: 1.5, clicks: [4.88] },
  { from: 6.35, rate: 1.5, clicks: [6.43, 6.95, 7.47, 8.9] },
  { from: 10.7, rate: 1.5, clicks: [10.9] },
];

/** Adding a widget: the gallery rises from the edit bar, and the pick flies onto the desktop. */
export const WidgetAddScene: React.FC<{ duration: number }> = ({ duration }) => {
  const stepLength = Math.round(duration / ADD_STEPS.length);
  const titleStyle = { left: 0, right: 0, top: 96 };
  return (
    <AbsoluteFill>
      {ADD_STEPS.map((step, index) => (
        <Sequence key={step.from} from={index * stepLength} durationInFrames={stepLength} name={`Add ${index + 1}`}>
          <ClipShot clip="widget-add" from={step.from} rate={step.rate} duration={stepLength} push={0.03} />
          {step.clicks.map((second) => (
            <Cue key={second} at={frameOfClip(second, step.from, step.rate)} sound="tick" />
          ))}
        </Sequence>
      ))}
      <Caption
        eyebrow="Add a widget"
        lines={["Press Add."]}
        at={4}
        leaveAt={stepLength - 8}
        tone="light"
        align="center"
        size={84}
        style={titleStyle}
      />
      <Caption
        eyebrow="Add a widget"
        lines={["Browse every design."]}
        at={stepLength + 2}
        leaveAt={2 * stepLength - 8}
        tone="light"
        align="center"
        size={84}
        style={titleStyle}
      />
      <Sequence from={2 * stepLength} layout="none">
        <LabelPill label="Click it" note="and it lands on your desktop" at={2} style={{ right: 70, bottom: 64 }} />
        <Cue at={frameOfClip(11.0, ADD_STEPS[2]?.from ?? 0, ADD_STEPS[2]?.rate)} sound="whoosh" volume={0.6} />
      </Sequence>
    </AbsoluteFill>
  );
};

const STATUS = { from: 0.45, rate: 1.875 };

/** The status area: sound, network and battery open from the pill at the top right. */
export const StatusScene: React.FC<{ duration: number }> = ({ duration }) => (
  <AbsoluteFill>
    <ClipShot clip="status" {...STATUS} duration={duration} zoom={1.45} focus={[100, 0]} />
    <Caption eyebrow="Status area" lines={["Sound, Wi-Fi", "and battery."]} at={4} style={{ left: 130, bottom: 130 }} />
    {[1.31, 4.03, 6.24].map((second) => (
      <Cue key={second} at={frameOfClip(second, STATUS.from, STATUS.rate)} sound="tick" />
    ))}
  </AbsoluteFill>
);

interface SettingsPart {
  from: number;
  rate: number;
  clicks: readonly number[];
}

/** Palettes, then the dock's animations, then the widgets'. */
const SETTINGS_PARTS: readonly SettingsPart[] = [
  { from: 1.2, rate: 1.5, clicks: [1.74, 2.69, 3.64] },
  { from: 5.9, rate: 1.2, clicks: [6.4, 7.79] },
  { from: 9.1, rate: 1.2, clicks: [9.58, 10.8] },
];
/** The Settings window was filmed at 1100 × 700, 1.6 times denser. */
const SETTINGS_WIDTH = 1300;
const SETTINGS_HEIGHT = (SETTINGS_WIDTH * 700) / 1100;

/** The Settings window, floating on the wallpaper. */
export const SettingsScene: React.FC<{ duration: number }> = ({ duration }) => {
  const frame = useCurrentFrame();
  const rise = glide(frame, 0, 14);
  const partLength = Math.round(duration / SETTINGS_PARTS.length);
  return (
    <AbsoluteFill>
      <Wallpaper />
      <div
        style={{
          position: "absolute",
          left: 560,
          top: 140,
          width: SETTINGS_WIDTH,
          height: SETTINGS_HEIGHT,
          borderRadius: 14,
          overflow: "hidden",
          boxShadow: "0 50px 120px rgba(20, 16, 50, 0.42), 0 0 0 1px rgba(255, 255, 255, 0.08)",
          transform: `translateY(${(1 - rise) * 80}px) scale(${(0.94 + 0.06 * rise) * (1 + 0.04 * glide(frame, 0, duration))})`,
          opacity: rise,
        }}
      >
        {SETTINGS_PARTS.map((part, index) => (
          <Sequence key={part.from} from={index * partLength} durationInFrames={partLength} layout="none">
            <OffthreadVideo
              src={staticFile("clips/settings.mp4")}
              trimBefore={Math.round(part.from * FPS)}
              playbackRate={part.rate}
              muted
              style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
            />
          </Sequence>
        ))}
      </div>
      <Caption
        eyebrow="Settings"
        lines={["Make it", "yours."]}
        at={4}
        leaveAt={partLength - 8}
        size={84}
        style={{ left: 100, top: 400 }}
      />
      <Caption
        eyebrow="Settings"
        lines={["Tune every", "motion."]}
        at={partLength + 2}
        size={84}
        style={{ left: 100, top: 400 }}
      />
      {SETTINGS_PARTS.flatMap((part, index) =>
        part.clicks.map((second) => (
          <Cue key={second} at={index * partLength + frameOfClip(second, part.from, part.rate)} sound="tick" />
        )),
      )}
    </AbsoluteFill>
  );
};

interface RecapShot {
  clip: string;
  from: number;
  zoom: number;
  focus: readonly [number, number];
  label: string;
}

/** Everything once more, one beat each, into the last hit. */
const RECAP: readonly RecapShot[] = [
  { clip: "notch-search", from: 4.5, zoom: 1.08, focus: [50, 0], label: "Search" },
  { clip: "notch-modes", from: 3.4, zoom: 1.35, focus: [50, 0], label: "Music" },
  { clip: "notch-modes", from: 9.0, zoom: 1.35, focus: [50, 0], label: "Timer" },
  { clip: "notch-modes", from: 12.6, zoom: 1.35, focus: [50, 0], label: "Recents" },
  { clip: "start", from: 4.0, zoom: 1, focus: [50, 50], label: "Start" },
  { clip: "widgets-clock", from: 4.2, zoom: 1.05, focus: [50, 50], label: "Widgets" },
  { clip: "dock", from: 8.6, zoom: 1.15, focus: [50, 100], label: "Dock" },
  { clip: "status", from: 3.3, zoom: 1.45, focus: [100, 0], label: "Status area" },
];

export const RecapScene: React.FC = () => (
  <AbsoluteFill>
    {RECAP.map((shot, index) => (
      <Sequence key={shot.label} from={beats(index)} durationInFrames={beats(1)} name={shot.label}>
        <ClipShot clip={shot.clip} from={shot.from} zoom={shot.zoom} focus={shot.focus} duration={beats(1)} push={0.06} />
        <AbsoluteFill style={{ background: "linear-gradient(180deg, transparent 55%, rgba(10, 10, 13, 0.55) 100%)" }} />
        <Caption lines={[shot.label]} at={0} tone="light" size={150} style={{ left: 120, bottom: 90 }} />
      </Sequence>
    ))}
  </AbsoluteFill>
);
