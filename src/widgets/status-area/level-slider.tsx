import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";

import { levelAt, levelForKey, levelForWheel } from "./level";

/** Changes reach Windows at most this often while dragging (the last one always does). */
const SEND_INTERVAL_MS = 50;

/**
 * Sends a stream of values (a drag) at a bounded rate: the first at once,
 * then at most one per interval, and always the last one.
 */
function useThrottledSend(send: (value: number) => void) {
  const sendRef = useRef(send);
  sendRef.current = send;
  const last = useRef(0);
  const pending = useRef<number | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (value: number) => {
    const wait = SEND_INTERVAL_MS - (performance.now() - last.current);
    if (wait <= 0) {
      window.clearTimeout(timer.current);
      timer.current = undefined;
      pending.current = null;
      last.current = performance.now();
      sendRef.current(value);
      return;
    }
    pending.current = value;
    if (timer.current !== undefined) return;
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      if (pending.current === null) return;
      last.current = performance.now();
      sendRef.current(pending.current);
      pending.current = null;
    }, wait);
  };
}

/**
 * The mouse wheel over `ref` turns `value` (a non-passive listener: the
 * panel must not scroll at the same time).
 */
export function useWheelLevel(ref: RefObject<HTMLElement | null>, value: number, onChange: (value: number) => void) {
  const state = useRef({ value, onChange });
  state.current = { value, onChange };
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const turn = (event: WheelEvent) => {
      event.preventDefault();
      const next = levelForWheel(state.current.value, event.deltaY);
      if (next !== state.current.value) state.current.onChange(next);
    };
    element.addEventListener("wheel", turn, { passive: false });
    return () => element.removeEventListener("wheel", turn);
  }, [ref]);
}

interface LevelSliderProps {
  label: string;
  /** 0 to 1, as Windows reports it. */
  value: number;
  /** Drawn dimmed: the level stays, the sound is off. */
  muted?: boolean;
  disabled?: boolean;
  /**
   * "bar": a thin track with a thumb (panels). "gauge": a tall rounded block
   * filling from the bottom, no thumb (the volume under the pill), with
   * `children` drawn in it (its icon).
   */
  variant?: "bar" | "gauge";
  children?: ReactNode;
  onChange: (value: number) => void;
}

/**
 * A level from 0 to 1. While the user drags, the slider follows the pointer
 * and ignores the values coming back from Windows (they lag behind); the
 * fill and the thumb move by transform only.
 */
export function LevelSlider({
  label,
  value,
  muted = false,
  disabled = false,
  variant = "bar",
  children,
  onChange,
}: LevelSliderProps) {
  const vertical = variant === "gauge";
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  // A step (wheel, key) shows at once, until Windows reports the new level.
  const [stepped, setStepped] = useState<number | null>(null);
  useEffect(() => setStepped(null), [value]);
  const send = useThrottledSend(onChange);
  const shown = dragged ?? stepped ?? value;

  const change = (next: number) => {
    if (disabled) return;
    setDragged(next);
    send(next);
  };

  // A wheel turn or a key is a single step: no drag to keep.
  const step = (next: number) => {
    if (disabled) return;
    setDragged(null);
    setStepped(next);
    send(next);
  };
  useWheelLevel(trackRef, shown, step);

  const fromPointer = (event: { clientX: number; clientY: number }) => {
    const track = trackRef.current;
    if (!track) return shown;
    const box = track.getBoundingClientRect();
    // A gauge fills upward: its bottom is 0.
    return vertical ? levelAt(box.bottom - event.clientY, 0, box.height) : levelAt(event.clientX, box.left, box.width);
  };

  const style = { "--level": shown } as CSSProperties;

  return (
    <div
      ref={trackRef}
      className={vertical ? "level-gauge" : "level-slider"}
      role="slider"
      aria-orientation={vertical ? "vertical" : "horizontal"}
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(shown * 100)}
      aria-disabled={disabled || undefined}
      data-muted={muted || undefined}
      data-dragging={dragged !== null || undefined}
      style={style}
      onPointerDown={(event) => {
        if (disabled || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        change(fromPointer(event));
      }}
      onPointerMove={(event) => {
        if (dragged === null || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        change(fromPointer(event));
      }}
      onPointerUp={(event) => {
        if (dragged === null) return;
        event.currentTarget.releasePointerCapture(event.pointerId);
        const final = fromPointer(event);
        send(final);
        setStepped(final);
        setDragged(null);
      }}
      onLostPointerCapture={() => setDragged(null)}
      onKeyDown={(event) => {
        const next = levelForKey(shown, event.key);
        if (next === null) return;
        event.preventDefault();
        step(next);
      }}
    >
      {vertical ? (
        <>
          <span className="level-gauge__fill" />
          <span className="level-gauge__content">{children}</span>
        </>
      ) : (
        <>
          <span className="level-slider__track">
            <span className="level-slider__fill" />
          </span>
          <span className="level-slider__rail" aria-hidden="true">
            <span className="level-slider__runner">
              <span className="level-slider__thumb" />
            </span>
          </span>
        </>
      )}
    </div>
  );
}
