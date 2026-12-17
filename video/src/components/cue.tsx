import { Html5Audio, Sequence, staticFile } from "remotion";

export type Sound = "whoosh" | "tick" | "pop";

/** How loud each sound sits under the music. */
const VOLUMES: Record<Sound, number> = { whoosh: 0.55, tick: 0.3, pop: 0.45 };

/** A sound effect at a frame of the scene (see audio/compose-music.py). */
export const Cue: React.FC<{ at: number; sound: Sound; volume?: number }> = ({ at, sound, volume = 1 }) => (
  <Sequence from={Math.max(0, at)} durationInFrames={30} name={`${sound} ${at}`} layout="none">
    <Html5Audio src={staticFile(`audio/${sound}.wav`)} volume={VOLUMES[sound] * volume} />
  </Sequence>
);
