import type { CSSProperties } from "react";
import { useCurrentFrame } from "remotion";
import { COLORS, FONT_FAMILY } from "../theme";
import { glide, pop } from "./motion";

interface LabelPillProps {
  label: string;
  /** Softer words after the label. */
  note?: string;
  at?: number;
  /** Frame it starts leaving; none: it stays to the end of the scene. */
  leaveAt?: number;
  size?: number;
  style?: CSSProperties;
}

/** A dark pill that reads over any picture: the name of what is on screen. */
export const LabelPill: React.FC<LabelPillProps> = ({ label, note, at = 0, leaveAt, size = 40, style }) => {
  const frame = useCurrentFrame();
  const progress = pop(frame, at) * (leaveAt === undefined ? 1 : 1 - glide(frame, leaveAt, leaveAt + 6));
  return (
    <div
      style={{
        position: "absolute",
        display: "flex",
        alignItems: "baseline",
        gap: size * 0.4,
        padding: `${size * 0.36}px ${size * 0.7}px`,
        borderRadius: 999,
        background: "rgba(12, 12, 15, 0.82)",
        boxShadow: "0 18px 50px rgba(10, 10, 20, 0.35), inset 0 0 0 1px rgba(255, 255, 255, 0.08)",
        backdropFilter: "blur(18px)",
        fontFamily: FONT_FAMILY,
        fontSize: size,
        fontWeight: 650,
        letterSpacing: "-0.02em",
        color: COLORS.text,
        opacity: Math.min(1, progress * 1.4),
        transform: `scale(${0.7 + 0.3 * progress})`,
        ...style,
      }}
    >
      <span>{label}</span>
      {note && <span style={{ color: COLORS.accent, fontWeight: 550, fontSize: size * 0.72 }}>{note}</span>}
    </div>
  );
};
