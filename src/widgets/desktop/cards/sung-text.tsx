import { useEffect, useMemo, useRef } from "react";

import type { LyricLine, NowPlaying } from "../../../shared/types";
import { currentPositionMs } from "../../music/use-now-playing";
import { timedWords } from "../layout/lyrics";

/** A smaller gap with the player is not worth a visible jump. */
const DRIFT_MS = 90;
/** Even a syllable takes some time to light up. */
const SHORTEST_WORD_MS = 90;

interface SungTextProps {
  line: LyricLine;
  /** When the next line starts; null for the last one. */
  nextAtMs: number | null;
  media: NowPlaying;
}

/** The line being sung: pale, each word turns bright from left to right as the voice goes. */
export function SungText({ line, nextAtMs, media }: SungTextProps) {
  const textRef = useRef<HTMLSpanElement>(null);
  const animations = useRef<Animation[]>([]);
  const words = useMemo(() => timedWords(line, nextAtMs), [line, nextAtMs]);

  useEffect(() => {
    const spans = [...(textRef.current?.children ?? [])];
    animations.current = spans.map((span, index) => {
      const { atMs = 0, endMs = 0 } = words[index] ?? {};
      const animation = span.animate({ "--sung": ["0%", "100%"] } as PropertyIndexedKeyframes, {
        delay: atMs - line.atMs,
        duration: Math.max(SHORTEST_WORD_MS, endMs - atMs),
        fill: "both",
      });
      // The player's position decides, in the effect below.
      animation.pause();
      return animation;
    });
    return () => animations.current.forEach((animation) => animation.cancel());
  }, [words, line]);

  // A seek, a pause or a correction of the player moves every word together.
  useEffect(() => {
    const now = currentPositionMs(media) - line.atMs;
    for (const animation of animations.current) {
      const drift = Math.abs(Number(animation.currentTime ?? 0) - now);
      if (media.playing && animation.playState === "running" && drift <= DRIFT_MS) continue;
      if (media.playing) animation.play();
      else animation.pause();
      // After `play`, which sends a finished animation back to its start.
      animation.currentTime = now;
    }
  }, [media, words, line]);

  return (
    <span ref={textRef}>
      {words.map(({ text }, index) => (
        <span key={index} className="desk-lyrics__word">
          {text}
        </span>
      ))}
    </span>
  );
}
