import { useCurrentFrame } from "remotion";
import { glide, ramp } from "./motion";

/** One leg of the pointer's way: from a point to another between two frames. */
export interface CursorMove {
  from: number;
  to: number;
  start: readonly [number, number];
  end: readonly [number, number];
}

interface CursorProps {
  moves: readonly CursorMove[];
  /** Frames the button goes down on. */
  presses?: readonly number[];
}

/** The mouse pointer, gliding along its moves and pressing on the beat. */
export const Cursor: React.FC<CursorProps> = ({ moves, presses = [] }) => {
  const frame = useCurrentFrame();
  const current = [...moves].reverse().find((move) => frame >= move.from) ?? moves[0];
  if (!current) return null;
  const progress = glide(frame, current.from, current.to);
  const x = current.start[0] + (current.end[0] - current.start[0]) * progress;
  const y = current.start[1] + (current.end[1] - current.start[1]) * progress;
  const pressed = presses.reduce(
    (scale, at) => Math.min(scale, 1 - 0.18 * ramp(frame, at - 3, at) * (1 - ramp(frame, at + 3, at + 6))),
    1,
  );
  return (
    <svg
      width="34"
      height="44"
      viewBox="0 0 17 22"
      style={{
        position: "absolute",
        left: x,
        top: y,
        transform: `scale(${pressed})`,
        transformOrigin: "2px 2px",
        filter: "drop-shadow(0 2px 3px rgba(0, 0, 0, 0.35))",
      }}
    >
      <path d="M1 1v17l4.6-4.4 3 6.8 2.8-1.2-3-6.6H15z" fill="#fff" stroke="#111" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
};
