import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { useI18n } from "../../i18n/i18n-context";
import type { NowPlaying } from "../../shared/types";
import { currentPositionMs, formatDuration, usePlaybackClock } from "./use-now-playing";

/** Keep showing the requested position until the player confirms the seek. */
const SEEK_CONFIRM_TIMEOUT_MS = 1600;
const KEYBOARD_SEEK_STEP_MS = 10_000;

interface PendingSeek {
  positionMs: number;
  requestedAt: number;
}

/**
 * The behavior of a seekable progress line, whatever it looks like: give
 * `trackRef` and `sliderProps` to the element the pointer runs along.
 */
export function useSeek(media: NowPlaying, onSeek: (positionMs: number) => void) {
  const { t } = useI18n();
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragFraction, setDragFraction] = useState<number | null>(null);
  const [pendingSeek, setPendingSeek] = useState<PendingSeek | null>(null);
  const clockPosition = usePlaybackClock(media);
  const duration = media.durationMs;

  // A newer reading from the player supersedes the optimistic position.
  useEffect(() => {
    if (pendingSeek && media.updatedAtMs > pendingSeek.requestedAt) setPendingSeek(null);
  }, [media.updatedAtMs, pendingSeek]);

  useEffect(() => {
    if (!pendingSeek) return;
    const timer = window.setTimeout(() => setPendingSeek(null), SEEK_CONFIRM_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [pendingSeek]);

  const fractionAt = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  };

  const commitSeek = (positionMs: number) => {
    // Whole milliseconds: a click lands between two of them.
    const clamped = Math.round(Math.min(duration, Math.max(0, positionMs)));
    setPendingSeek({ positionMs: clamped, requestedAt: Date.now() });
    onSeek(clamped);
  };

  /** Where the user put it, until the player follows; null when it simply plays. */
  const heldPosition = dragFraction !== null ? dragFraction * duration : (pendingSeek?.positionMs ?? null);
  const shownPosition = heldPosition ?? clockPosition;

  const sliderProps = {
    role: "slider",
    tabIndex: media.canSeek ? 0 : -1,
    "aria-label": t("music.position"),
    "aria-valuemin": 0,
    "aria-valuemax": Math.round(duration / 1000),
    "aria-valuenow": Math.round(shownPosition / 1000),
    "aria-valuetext": t("music.positionValue", {
      position: formatDuration(shownPosition),
      duration: formatDuration(duration),
    }),
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      if (!media.canSeek) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragFraction(fractionAt(event.clientX));
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      if (dragFraction !== null) setDragFraction(fractionAt(event.clientX));
    },
    onPointerUp: (event: PointerEvent<HTMLDivElement>) => {
      if (dragFraction === null) return;
      commitSeek(fractionAt(event.clientX) * duration);
      setDragFraction(null);
    },
    onPointerCancel: () => setDragFraction(null),
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
      const directions: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 };
      const direction = directions[event.key];
      if (!media.canSeek || direction === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      commitSeek(currentPositionMs(media) + direction * KEYBOARD_SEEK_STEP_MS);
    },
  };

  return { trackRef, sliderProps, heldPosition, shownPosition, dragging: dragFraction !== null };
}
