import { AbsoluteFill, Img, Sequence, staticFile, useCurrentFrame } from "remotion";
import { beats } from "../beat";
import { Flash } from "../components/backdrops";
import { Caption } from "../components/caption";
import { ClipShot, frameOfClip } from "../components/clip-shot";
import { Cue } from "../components/cue";
import { Cursor } from "../components/cursor";
import { Genie, type Frame, type Neck } from "../components/genie";
import { LabelPill } from "../components/label-pill";
import { glide, ramp } from "../components/motion";
import { MINIMISE_BUTTON, TERMINAL_HEIGHT, TERMINAL_WIDTH, TerminalWindow } from "../components/terminal-window";
import { FPS } from "../theme";

const DOCK_CAPTION_PLACE = { left: 130, top: 110 };

const SWEEP = { from: 0.55, rate: 3.4 };
const VOLUME = { from: 6.6, rate: 1.45 };

/** A hand sweeps over the dock (magnification), then the wheel turns the volume up. */
export const DockScene: React.FC<{ duration: number }> = ({ duration }) => {
  const half = beats(3);
  return (
    <AbsoluteFill>
      <Sequence durationInFrames={half} name="Sweep">
        <ClipShot clip="dock" {...SWEEP} duration={half} zoom={1.08} focus={[50, 100]} />
        <Caption eyebrow="The dock" lines={["Icons that grow", "under your hand."]} at={2} style={DOCK_CAPTION_PLACE} />
      </Sequence>
      <Sequence from={half} durationInFrames={duration - half} name="Volume">
        <ClipShot clip="dock" {...VOLUME} duration={duration - half} zoom={1.25} focus={[50, 100]} />
        <Caption eyebrow="The dock" lines={["Scroll for", "the volume."]} at={2} style={DOCK_CAPTION_PLACE} />
        {[6.789, 6.929, 7.069, 7.209, 7.349, 7.489].map((second) => (
          <Cue key={second} at={frameOfClip(second, VOLUME.from, VOLUME.rate)} sound="tick" volume={0.6} />
        ))}
      </Sequence>
    </AbsoluteFill>
  );
};

const START = { from: 1.55, rate: 1.4 };

/** The new Start panel lands on the drop: your picture, then All apps slides it away. */
export const StartScene: React.FC<{ duration: number }> = ({ duration }) => {
  const at = (second: number) => frameOfClip(second, START.from, START.rate);
  const allApps = at(6.6);
  return (
    <AbsoluteFill>
      <ClipShot clip="start" {...START} duration={duration} push={0.05} />
      <LabelPill label="Start panel" note="with your own picture" at={10} leaveAt={allApps - 6} style={{ left: 70, top: 56 }} />
      <Sequence from={allApps} layout="none">
        <LabelPill label="All apps" note="one slide away" at={0} style={{ left: 70, top: 56 }} />
      </Sequence>
      <Flash />
      <Cue at={allApps} sound="tick" />
      <Cue at={allApps + 2} sound="whoosh" volume={0.5} />
      <Cue at={at(9.5)} sound="tick" />
    </AbsoluteFill>
  );
};

const COLOURS = ["start-bordeaux", "start-light", "start-widgets", "start-bordeaux"] as const;

/** The same panel in other colours, one beat each. */
export const ColoursScene: React.FC = () => (
  <AbsoluteFill>
    {COLOURS.map((clip, index) => (
      <Sequence key={`${clip}-${index}`} from={beats(index)} durationInFrames={beats(1)} name={clip}>
        <ClipShot clip={clip} from={index === 3 ? 1.2 : 0.9} duration={beats(1)} zoom={index === 3 ? 1.12 : 1} />
      </Sequence>
    ))}
    <LabelPill label="Any colour" note="light or dark" at={2} style={{ left: 70, top: 56 }} />
  </AbsoluteFill>
);

/** The terminal window, and the Terminal icon of the dock it goes into (dock-rest.jpg). */
const WINDOW: Frame = { left: 820, top: 150, width: TERMINAL_WIDTH, height: TERMINAL_HEIGHT };
const NECK: Neck = { center: 1418, halfWidth: 40, y: 985 };
const GENIE_FRAMES = Math.round(0.55 * FPS);

/** A window poured into its icon in the dock, and poured back out of it. */
export const GenieScene: React.FC = () => {
  const frame = useCurrentFrame();
  const minimiseAt = beats(1);
  const restoreAt = beats(5);
  const progress = frame < restoreAt ? glide(frame, minimiseAt, minimiseAt + GENIE_FRAMES) : glide(frame, restoreAt, restoreAt + GENIE_FRAMES, [1, 0]);
  const landed = minimiseAt + GENIE_FRAMES;
  const glow = ramp(frame, landed, landed + 4) * (1 - ramp(frame, landed + 6, landed + 22));
  const button: [number, number] = [WINDOW.left + MINIMISE_BUTTON.x, WINDOW.top + MINIMISE_BUTTON.y];
  const icon: [number, number] = [NECK.center - 4, NECK.y + 4];
  return (
    <AbsoluteFill>
      <Img src={staticFile("dock-rest.jpg")} style={{ width: "100%", height: "100%" }} />
      <div
        style={{
          position: "absolute",
          left: NECK.center - 90,
          top: NECK.y - 70,
          width: 180,
          height: 180,
          borderRadius: "50%",
          background: "radial-gradient(circle, rgba(255, 210, 160, 0.55) 0%, transparent 65%)",
          opacity: glow,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: WINDOW.left,
          top: WINDOW.top,
          width: WINDOW.width,
          height: WINDOW.height,
          borderRadius: 12,
          boxShadow: "0 40px 90px rgba(20, 16, 50, 0.38)",
          opacity: 1 - ramp(progress, 0, 0.25),
        }}
      />
      <Genie progress={progress} window={WINDOW} neck={NECK}>
        <TerminalWindow />
      </Genie>
      <Caption eyebrow="Genie effect" lines={["Windows pour", "into the dock."]} at={2} style={{ left: 120, top: 150 }} size={88} />
      <Cursor
        moves={[
          { from: 0, to: minimiseAt - 3, start: [1300, 820], end: button },
          { from: landed + 4, to: restoreAt - 3, start: button, end: icon },
          { from: restoreAt + GENIE_FRAMES + 4, to: restoreAt + GENIE_FRAMES + 20, start: icon, end: [1240, 860] },
        ]}
        presses={[minimiseAt, restoreAt]}
      />
      <Cue at={minimiseAt - 1} sound="tick" />
      <Cue at={minimiseAt} sound="whoosh" />
      <Cue at={landed} sound="pop" />
      <Cue at={restoreAt - 1} sound="tick" />
      <Cue at={restoreAt} sound="whoosh" />
    </AbsoluteFill>
  );
};
