import { AbsoluteFill, useCurrentFrame } from "remotion";

/**
 * The soft wallpaper of the README's screenshots, drifting slowly so that the
 * still parts of the video never look frozen.
 */
export const Wallpaper: React.FC = () => {
  const frame = useCurrentFrame();
  const drift = Math.sin(frame / 140) * 6;
  return (
    <AbsoluteFill
      style={{
        background: [
          `radial-gradient(60% 70% at ${18 + drift}% 12%, #a9b6ea 0%, transparent 70%)`,
          `radial-gradient(50% 60% at ${58 - drift}% 18%, #8e9fe0 0%, transparent 70%)`,
          `radial-gradient(55% 60% at 22% ${92 - drift}%, #dcb6d8 0%, transparent 70%)`,
          `radial-gradient(55% 65% at ${84 + drift}% 78%, #eeaa8c 0%, transparent 70%)`,
          "linear-gradient(135deg, #b4bde8 0%, #cdb8dc 55%, #e8b4a2 100%)",
        ].join(", "),
      }}
    />
  );
};
