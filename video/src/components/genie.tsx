import type { ReactNode } from "react";

export interface Frame {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The icon in the dock the window goes through. */
export interface Neck {
  center: number;
  halfWidth: number;
  y: number;
}

/** Strips the window is cut into: enough for its sides to read as curves. */
const ROWS = 64;
/** The window leans towards the icon first, then slides into it (as in window_effects/genie.rs). */
const LEAN_UNTIL = 0.45;
const SLIDE_FROM = 0.2;

const smooth = (value: number) => {
  const clamped = Math.min(1, Math.max(0, value));
  return clamped * clamped * (3 - 2 * clamped);
};

/**
 * Where the point (`u`, `v`) of the window, both 0 to 1 from its top left
 * corner, is at `progress`: 0 the window in place, 1 all of it in the icon.
 * The same curve as the app's genie (src-tauri/src/window_effects/genie.rs).
 */
export function geniePoint(u: number, v: number, progress: number, window: Frame, neck: Neck): [number, number] {
  const lean = smooth(progress / LEAN_UNTIL);
  const slide = smooth((progress - SLIDE_FROM) / (1 - SLIDE_FROM));
  const bottom = window.top + window.height;
  const depth = Math.max(neck.y - window.top, 1);
  const flowing = window.top + v * (window.height + lean * (neck.y - bottom)) + slide * depth;
  // What reached the icon is inside it.
  const y = Math.min(flowing, Math.max(neck.y, window.top));
  const narrowing = lean * smooth((y - window.top) / depth);
  const towards = (from: number, to: number) => from + (to - from) * narrowing;
  const left = towards(window.left, neck.center - neck.halfWidth);
  const right = towards(window.left + window.width, neck.center + neck.halfWidth);
  return [left + u * (right - left), y];
}

interface GenieProps {
  progress: number;
  window: Frame;
  neck: Neck;
  /** The window's picture, drawn at `window.width` × `window.height`. */
  children: ReactNode;
}

/**
 * A window poured into its icon: cut into horizontal strips, each one squeezed
 * into the trapezoid the curve gives it.
 */
export const Genie: React.FC<GenieProps> = ({ progress, window, neck, children }) => {
  if (progress <= 0) {
    return (
      <div style={{ position: "absolute", left: window.left, top: window.top, width: window.width, height: window.height }}>
        {children}
      </div>
    );
  }
  const rowHeight = window.height / ROWS;
  const strips: ReactNode[] = [];
  for (let row = 0; row < ROWS; row += 1) {
    const [topLeft, top] = geniePoint(0, row / ROWS, progress, window, neck);
    const [topRight] = geniePoint(1, row / ROWS, progress, window, neck);
    const [bottomLeft, bottom] = geniePoint(0, (row + 1) / ROWS, progress, window, neck);
    const [bottomRight] = geniePoint(1, (row + 1) / ROWS, progress, window, neck);
    const height = bottom - top;
    if (height < 0.05) continue;
    const boxLeft = Math.min(topLeft, bottomLeft);
    const boxWidth = Math.max(topRight, bottomRight) - boxLeft;
    const middleLeft = (topLeft + bottomLeft) / 2 - boxLeft;
    const middleWidth = (topRight - topLeft + bottomRight - bottomLeft) / 2;
    const clip = `polygon(${topLeft - boxLeft}px 0, ${topRight - boxLeft}px 0, ${bottomRight - boxLeft}px 100%, ${bottomLeft - boxLeft}px 100%)`;
    strips.push(
      <div
        key={row}
        style={{
          position: "absolute",
          left: boxLeft,
          top,
          width: boxWidth,
          // A hair taller: no seam between two strips.
          height: height + 0.6,
          overflow: "hidden",
          clipPath: clip,
        }}
      >
        <div
          style={{
            position: "absolute",
            left: middleLeft,
            top: 0,
            width: window.width,
            height: window.height,
            transformOrigin: "0 0",
            transform: `scale(${middleWidth / window.width}, ${height / rowHeight}) translateY(${-row * rowHeight}px)`,
          }}
        >
          {children}
        </div>
      </div>,
    );
  }
  return <>{strips}</>;
};
