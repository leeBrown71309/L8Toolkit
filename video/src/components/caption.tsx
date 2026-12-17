import type { CSSProperties } from "react";
import { useCurrentFrame } from "remotion";
import { COLORS, FONT_FAMILY } from "../theme";
import { glide, snap } from "./motion";

export interface CaptionProps {
  eyebrow?: string;
  lines: readonly string[];
  /** Frame of the scene the first word lands on. */
  at?: number;
  /** Frame it starts leaving; none: it stays to the end of the scene. */
  leaveAt?: number;
  /** Ink on the light wallpaper, or light text on the night. */
  tone?: "ink" | "light";
  size?: number;
  align?: "left" | "center" | "right";
  style?: CSSProperties;
}

/** Frames between two words coming in. */
const WORD_STAGGER = 3;

/** Big words that come in one after the other, on the beat. */
export const Caption: React.FC<CaptionProps> = ({
  eyebrow,
  lines,
  at = 0,
  leaveAt,
  tone = "ink",
  size = 96,
  align = "left",
  style,
}) => {
  const frame = useCurrentFrame();
  const leaving = leaveAt === undefined ? 0 : glide(frame, leaveAt, leaveAt + 8);
  const eyebrowIn = snap(frame, at - 2);
  let wordIndex = 0;
  return (
    <div
      style={{
        position: "absolute",
        fontFamily: FONT_FAMILY,
        textAlign: align,
        color: tone === "ink" ? COLORS.ink : COLORS.text,
        opacity: 1 - leaving,
        transform: `translateY(${-leaving * 36}px)`,
        ...style,
      }}
    >
      {eyebrow && (
        <div
          style={{
            fontSize: size * 0.26,
            fontWeight: 700,
            letterSpacing: "0.16em",
            textTransform: "uppercase",
            color: tone === "ink" ? COLORS.accentDeep : COLORS.accent,
            marginBottom: size * 0.2,
            opacity: eyebrowIn,
            transform: `translateY(${(1 - eyebrowIn) * 16}px)`,
          }}
        >
          {eyebrow}
        </div>
      )}
      {lines.map((line, lineIndex) => {
        const words = line.split(" ");
        return (
          <div
            key={`${lineIndex}-${line}`}
            style={{ fontSize: size, fontWeight: 700, letterSpacing: "-0.045em", lineHeight: 1.04 }}
          >
            {words.map((word, index) => {
              const progress = snap(frame, at + wordIndex * WORD_STAGGER);
              wordIndex += 1;
              return (
                <span
                  key={`${index}-${word}`}
                  style={{
                    display: "inline-block",
                    marginRight: index < words.length - 1 ? "0.24em" : 0,
                    opacity: progress,
                    transform: `translateY(${(1 - progress) * 0.5}em)`,
                    filter: `blur(${(1 - progress) * 12}px)`,
                  }}
                >
                  {word}
                </span>
              );
            })}
          </div>
        );
      })}
    </div>
  );
};
