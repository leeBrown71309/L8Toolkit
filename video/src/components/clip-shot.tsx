import { AbsoluteFill, OffthreadVideo, staticFile, useCurrentFrame } from "remotion";
import { FPS } from "../theme";
import { glide, snap } from "./motion";

export interface ClipShotProps {
  /** A clip of public/clips, without its extension. */
  clip: string;
  /** The second of the clip the shot starts at. */
  from: number;
  /** How fast the clip plays: the captures are slow motion, cut to the music. */
  rate?: number;
  /** Frames the shot lasts: the camera push spreads over them. */
  duration: number;
  /** How close the camera is, towards `focus` (% of the frame). */
  zoom?: number;
  focus?: readonly [number, number];
  /** How much closer the camera gets during the shot. */
  push?: number;
  /** A quick punch in as the shot cuts in, on the beat. */
  punch?: boolean;
}

/** The frame of the shot at which the clip reaches `second`. */
export function frameOfClip(second: number, from: number, rate = 1): number {
  return Math.round(((second - from) / rate) * FPS);
}

/** A clip of the app, full frame, filmed by a camera that moves a little. */
export const ClipShot: React.FC<ClipShotProps> = ({
  clip,
  from,
  rate = 1,
  duration,
  zoom = 1,
  focus = [50, 50],
  push = 0.03,
  punch = true,
}) => {
  const frame = useCurrentFrame();
  const entrance = punch ? 1 + 0.07 * (1 - snap(frame)) : 1;
  const scale = zoom * (1 + push * glide(frame, 0, duration)) * entrance;
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      <AbsoluteFill style={{ transform: `scale(${scale})`, transformOrigin: `${focus[0]}% ${focus[1]}%` }}>
        <OffthreadVideo
          src={staticFile(`clips/${clip}.mp4`)}
          trimBefore={Math.round(from * FPS)}
          playbackRate={rate}
          muted
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
