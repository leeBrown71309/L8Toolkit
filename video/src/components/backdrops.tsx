import { AbsoluteFill, useCurrentFrame } from "remotion";
import { COLORS } from "../theme";
import { ramp } from "./motion";

/** The dark stage of the titles, with the app's warm glow drifting in it. */
export const Night: React.FC = () => {
  const frame = useCurrentFrame();
  const drift = Math.sin(frame / 50) * 5;
  return (
    <AbsoluteFill
      style={{
        background: [
          `radial-gradient(45% 55% at ${30 + drift}% 35%, rgba(240, 150, 90, 0.26) 0%, transparent 70%)`,
          `radial-gradient(45% 60% at ${72 - drift}% 68%, rgba(110, 130, 225, 0.24) 0%, transparent 70%)`,
          COLORS.night,
        ].join(", "),
      }}
    />
  );
};

/** A white flash fading away: the cut lands on a hit of the music. */
export const Flash: React.FC<{ strength?: number }> = ({ strength = 0.7 }) => {
  const frame = useCurrentFrame();
  return <AbsoluteFill style={{ background: "#fff", opacity: ramp(frame, 0, 9, [strength, 0]), pointerEvents: "none" }} />;
};
