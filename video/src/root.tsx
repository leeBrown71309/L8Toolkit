import { AbsoluteFill, Composition, Html5Audio, Sequence, staticFile } from "remotion";
import { BAR, beats, DROP, FINAL_HIT, GROOVE_START, TOTAL_FRAMES, WIDGETS_DROP } from "./beat";
import { Flash } from "./components/backdrops";
import {
  DesktopScene,
  GalleriesScene,
  GALLERIES_DURATION,
  RecapScene,
  SettingsScene,
  StatusScene,
  WidgetAddScene,
} from "./scenes/desktop-scenes";
import { ColoursScene, DockScene, GenieScene, StartScene } from "./scenes/dock-scenes";
import { AccentScene, BrightnessScene, NotchModesScene, NotchSearchScene, NOTCH_MODES_DURATION } from "./scenes/notch-scenes";
import { IntroScene, OutroScene, TitleCard } from "./scenes/titles";
import { FPS, VIDEO_HEIGHT, VIDEO_WIDTH } from "./theme";

interface Scene {
  name: string;
  duration: number;
  render: (duration: number) => React.ReactNode;
}

/** The video, scene after scene, each one a whole number of beats long. */
const SCENES: readonly Scene[] = [
  { name: "Intro", duration: GROOVE_START, render: (duration) => <IntroScene duration={duration} /> },
  { name: "Search", duration: 2 * BAR, render: (duration) => <NotchSearchScene duration={duration} /> },
  { name: "Notch modes", duration: NOTCH_MODES_DURATION, render: () => <NotchModesScene /> },
  { name: "Quick Accent", duration: BAR, render: (duration) => <AccentScene duration={duration} /> },
  { name: "Brightness", duration: BAR, render: (duration) => <BrightnessScene duration={duration} /> },
  { name: "Dock", duration: beats(6), render: (duration) => <DockScene duration={duration} /> },
  { name: "Start title", duration: beats(2), render: () => <TitleCard small="Meet the new" big="Start." /> },
  { name: "Start", duration: 3 * BAR, render: (duration) => <StartScene duration={duration} /> },
  { name: "Colours", duration: BAR, render: () => <ColoursScene /> },
  { name: "Genie", duration: 2 * BAR, render: () => <GenieScene /> },
  { name: "Desktop", duration: beats(6), render: (duration) => <DesktopScene duration={duration} /> },
  { name: "Widgets title", duration: beats(2), render: () => <TitleCard small="Pick from" big="37 designs." /> },
  { name: "Galleries", duration: GALLERIES_DURATION, render: () => <GalleriesScene /> },
  { name: "Add a widget", duration: 3 * BAR, render: (duration) => <WidgetAddScene duration={duration} /> },
  { name: "Status area", duration: 2 * BAR, render: (duration) => <StatusScene duration={duration} /> },
  { name: "Settings", duration: 3 * BAR, render: (duration) => <SettingsScene duration={duration} /> },
  { name: "Recap", duration: 2 * BAR, render: () => <RecapScene /> },
  { name: "Outro", duration: TOTAL_FRAMES - FINAL_HIT, render: (duration) => <OutroScene duration={duration} /> },
];

const startOf = (name: string) => {
  let start = 0;
  for (const scene of SCENES) {
    if (scene.name === name) return start;
    start += scene.duration;
  }
  throw new Error(`No scene named ${name}`);
};

const Reel: React.FC = () => {
  let start = 0;
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      {SCENES.map((scene) => {
        const from = start;
        start += scene.duration;
        return (
          <Sequence key={scene.name} name={scene.name} from={from} durationInFrames={scene.duration}>
            {scene.render(scene.duration)}
          </Sequence>
        );
      })}
      <Sequence from={FINAL_HIT} durationInFrames={12} name="Last hit">
        <Flash strength={0.55} />
      </Sequence>
    </AbsoluteFill>
  );
};

/** The README's video, with its music. */
const Presentation: React.FC = () => (
  <>
    <Reel />
    <Html5Audio src={staticFile("audio/music.wav")} />
  </>
);

/** The README's GIF: the notch's search, then its music and timer (8 s, small enough for a README). */
const TEASER_FROM = GROOVE_START;
const TEASER_LENGTH = 4 * BAR;
const Teaser: React.FC = () => (
  <Sequence from={-TEASER_FROM}>
    <Reel />
  </Sequence>
);

export const RemotionRoot: React.FC = () => {
  // The timeline must land on the music's parts (see beat.ts).
  const landings = { Start: DROP, Galleries: WIDGETS_DROP, Outro: FINAL_HIT };
  for (const [name, frame] of Object.entries(landings)) {
    if (startOf(name) !== frame) throw new Error(`${name} starts at ${startOf(name)}, the music at ${frame}`);
  }
  return (
    <>
      <Composition
        id="Presentation"
        component={Presentation}
        durationInFrames={TOTAL_FRAMES}
        fps={FPS}
        width={VIDEO_WIDTH}
        height={VIDEO_HEIGHT}
      />
      <Composition
        id="Teaser"
        component={Teaser}
        durationInFrames={TEASER_LENGTH}
        fps={FPS}
        width={VIDEO_WIDTH}
        height={VIDEO_HEIGHT}
      />
    </>
  );
};
