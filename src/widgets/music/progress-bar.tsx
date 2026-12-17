import { useEffect, useRef, type ReactNode } from "react";

import type { NowPlaying } from "../../shared/types";
import { currentPositionMs, formatDuration } from "./use-now-playing";
import { useSeek } from "./use-seek";
import { layoutWave, WAVE_AMPLITUDE } from "./wave-path";

/** Height of the drawing, in CSS pixels: room for the crests and the stroke. */
const WAVE_HEIGHT = 14;
/** The wave travels one wavelength in this time while playing. */
const WAVE_PERIOD_MS = 1500;
/** Share of the gap to the target amplitude covered per 60 Hz frame. */
const AMPLITUDE_EASE_PER_FRAME = 0.12;
const FRAME_MS = 1000 / 60;

interface ProgressBarProps {
  media: NowPlaying;
  onSeek: (positionMs: number) => void;
  /** Rendered between the elapsed time and the duration (the controls). */
  children?: ReactNode;
  /** The line alone, without the times under it. */
  bare?: boolean;
}

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Seekable progress line. The played part is a travelling wave (it settles
 * into a straight line on pause), the rest a flat line, both in the cover's
 * color. A requestAnimationFrame loop rewrites the SVG paths directly, so the
 * wave moves at the display's refresh rate without any React render.
 */
export function ProgressBar({ media, onSeek, children, bare = false }: ProgressBarProps) {
  const { trackRef, sliderProps, heldPosition, shownPosition, dragging } = useSeek(media, onSeek);
  const playedRef = useRef<SVGPathElement>(null);
  const remainingRef = useRef<SVGPathElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  const widthRef = useRef(0);
  const amplitudeRef = useRef(0);
  const phaseRef = useRef(0);
  /** Draws one frame; set by the animation effect, called again on resize. */
  const repaintRef = useRef<(() => void) | null>(null);
  const duration = media.durationMs;

  // The path is laid out in pixels, so it follows the track's real width.
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    // The panel may mount on a hidden tab (width 0): draw again once it shows.
    const observer = new ResizeObserver(([entry]) => {
      widthRef.current = entry?.contentRect.width ?? track.clientWidth;
      repaintRef.current?.();
    });
    observer.observe(track);
    widthRef.current = track.clientWidth;
    return () => observer.disconnect();
  }, [duration > 0]);

  useEffect(() => {
    if (duration <= 0) return;
    const reducedMotion = prefersReducedMotion();
    const targetAmplitude = media.playing ? WAVE_AMPLITUDE : 0;
    let frame = 0;
    let lastTime = performance.now();

    const paint = (now: number) => {
      // Capped, so a frame after a long pause (hidden window) does not jump; never
      // negative: the first frame of a busy page can be dated before this effect.
      const elapsed = Math.max(0, Math.min(100, now - lastTime));
      const frames = elapsed / FRAME_MS;
      lastTime = now;
      const amplitude = amplitudeRef.current;
      const settled = Math.abs(targetAmplitude - amplitude) < 0.02;
      amplitudeRef.current = settled
        ? targetAmplitude
        : amplitude + (targetAmplitude - amplitude) * (1 - (1 - AMPLITUDE_EASE_PER_FRAME) ** frames);
      if (media.playing && !reducedMotion) {
        phaseRef.current = (phaseRef.current + (elapsed / WAVE_PERIOD_MS) * Math.PI * 2) % (Math.PI * 2);
      }

      const position = heldPosition ?? currentPositionMs(media);
      const fraction = Math.min(1, Math.max(0, position / duration));
      const layout = layoutWave(widthRef.current, WAVE_HEIGHT, fraction, amplitudeRef.current, phaseRef.current);
      playedRef.current?.setAttribute("d", layout.played);
      remainingRef.current?.setAttribute("d", layout.remaining);
      if (thumbRef.current) thumbRef.current.style.transform = `translateX(${layout.thumbX}px)`;

      // A hidden panel (another tab, the notch folded) has no width: the
      // loop stops, and the ResizeObserver starts it again when it shows.
      const visible = widthRef.current > 0;
      const animating = visible && ((media.playing && !reducedMotion) || amplitudeRef.current !== targetAmplitude);
      if (animating) frame = requestAnimationFrame(paint);
    };
    repaintRef.current = () => {
      cancelAnimationFrame(frame);
      paint(performance.now());
    };
    // First drawing right away: animation frames pause while the window is hidden.
    paint(lastTime);
    return () => {
      repaintRef.current = null;
      cancelAnimationFrame(frame);
    };
  }, [media, duration, heldPosition]);

  // Live streams have no duration: only the controls make sense.
  if (duration <= 0) return <div className="progress__row progress__row--controls-only">{children}</div>;

  return (
    <div className="progress" data-seekable={media.canSeek} data-dragging={dragging}>
      <div ref={trackRef} className="progress__hit-area" {...sliderProps}>
        <svg className="progress__wave" height={WAVE_HEIGHT} aria-hidden="true">
          <path ref={remainingRef} className="progress__remaining" />
          <path ref={playedRef} className="progress__played" />
        </svg>
        <span ref={thumbRef} className="progress__thumb" />
      </div>
      {!bare && (
        <div className="progress__row">
          <span className="progress__time">{formatDuration(shownPosition)}</span>
          {children}
          <span className="progress__time progress__time--end">{formatDuration(duration)}</span>
        </div>
      )}
    </div>
  );
}
