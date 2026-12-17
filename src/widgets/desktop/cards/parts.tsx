/** The drawings several widgets share: rings, segments, curves, weather pictograms. */
import { useId, useMemo, type CSSProperties, type ReactNode } from "react";

import type { Sky } from "../../../shared/types";
import { areaPath, curvePath, DOT_COLUMNS, DOT_ROWS, skyDots } from "../layout/plot";

import "./parts.css";

/** From there a level asks for attention, and leaves the accent for the alert color. */
const HIGH_LEVEL = 90;

const levelStyle = (level: number) => ({ "--level": Math.round(level) }) as CSSProperties;

interface RingProps {
  /** 0 to 100. */
  level: number;
  /** Width of the stroke, for a ring 100 units wide. */
  thickness?: number;
  /** A level that is bad when low (a battery) says so itself. */
  alert?: boolean;
  className?: string;
  children?: ReactNode;
}

export function Ring({ level, thickness = 9, alert = level >= HIGH_LEVEL, className = "", children }: RingProps) {
  const radius = 50 - thickness / 2;
  return (
    <div className={`desk-ring ${className}`} data-alert={alert || undefined} style={levelStyle(level)}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className="desk-ring__track" cx="50" cy="50" r={radius} strokeWidth={thickness} />
        <circle className="desk-ring__level" cx="50" cy="50" r={radius} strokeWidth={thickness} pathLength={100} />
      </svg>
      {children && <div className="desk-ring__center">{children}</div>}
    </div>
  );
}

interface SegmentsProps {
  level: number;
  count: number;
  upright?: boolean;
  alert?: boolean;
}

/** A level as lamps that light one after the other. */
export function Segments({ level, count, upright = false, alert = level >= HIGH_LEVEL }: SegmentsProps) {
  // The first lamp stays on: something running at 1 % is still running.
  const lit = level <= 0 ? 0 : Math.max(1, Math.round((level / 100) * count));
  return (
    <div className="desk-segments" data-upright={upright || undefined} data-alert={alert || undefined}>
      {Array.from({ length: count }, (_, index) => (
        <i key={index} data-lit={index < lit || undefined} />
      ))}
    </div>
  );
}

interface CurveProps {
  values: readonly number[];
  max?: number;
  /** "accent": the main series, with its area. "quiet": a second one, a line only. */
  tone?: "accent" | "quiet";
}

export function Curve({ values, max = 100, tone = "accent" }: CurveProps) {
  const gradient = useId();
  return (
    <svg className="desk-curve" data-tone={tone} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {tone === "accent" && (
        <>
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--accent)" stopOpacity="0.42" />
              <stop offset="1" stopColor="var(--accent)" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          <path d={areaPath(values, max)} fill={`url(#${gradient})`} />
        </>
      )}
      <path className="desk-curve__line" d={curvePath(values, max)} />
    </svg>
  );
}

const CLOUD = "M15 37.5a8.8 8.8 0 0 1-1-17.5A12.4 12.4 0 0 1 37.6 17.800a9.900 9.900 0 0 1-1.500 19.700Z";
const MOON = "M30.500 8.500a16 16 0 1 0 10 22.500A13.500 13.500 0 0 1 30.500 8.500Z";
const SMALL_MOON = "M34.500 4.500a9.500 9.500 0 1 0 8.500 13A8 8 0 0 1 34.500 4.500Z";
const RAYS = Array.from({ length: 8 }, (_, index) => index * 45);

interface SkyIconProps {
  sky: Sky;
  daylight: boolean;
  size: number;
}

/** A weather pictogram: the same sun, moon and cloud, put together for each sky. */
export function SkyIcon({ sky, daylight, size }: SkyIconProps) {
  const id = useId();
  const sun = `${id}sun`;
  const cloud = `${id}cloud`;
  const clouded = sky !== "clear" && sky !== "fog";
  const wet = sky === "rain" || sky === "drizzle" || sky === "storm" || sky === "snow";
  return (
    <svg className="desk-sky-icon" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <linearGradient id={sun} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor="#ffd978" />
          <stop offset="1" stopColor="#ff9d3c" />
        </linearGradient>
        <linearGradient id={cloud} x1="0.2" y1="0" x2="0.5" y2="1">
          <stop offset="0" stopColor="var(--cloud-light)" />
          <stop offset="1" stopColor="var(--cloud-dark)" />
        </linearGradient>
      </defs>
      {sky === "clear" &&
        (daylight ? (
          <>
            <circle cx="24" cy="24" r="10.500" fill={`url(#${sun})`} />
            {RAYS.map((angle) => (
              <path
                key={angle}
                d="M24 5.500v4"
                stroke="#ffb44f"
                strokeWidth="3"
                strokeLinecap="round"
                transform={`rotate(${angle} 24 24)`}
              />
            ))}
          </>
        ) : (
          <path d={MOON} fill="var(--moon)" />
        ))}
      {sky === "partlyCloudy" &&
        (daylight ? (
          <circle cx="33" cy="15" r="9" fill={`url(#${sun})`} />
        ) : (
          <path d={SMALL_MOON} fill="var(--moon)" />
        ))}
      {clouded && <path d={CLOUD} fill={`url(#${cloud})`} transform={wet ? "translate(0 -6)" : undefined} />}
      {(sky === "rain" || sky === "drizzle") && (
        <path
          className="desk-sky-icon__rain"
          d={sky === "rain" ? "M16 36l-2.500 6M24.500 36l-2.500 6M33 36l-2.500 6" : "M19 37l-1.200 3M30 37l-1.200 3"}
        />
      )}
      {sky === "snow" && (
        <g className="desk-sky-icon__snow">
          <circle cx="15.500" cy="37.500" r="2" />
          <circle cx="24" cy="42" r="2" />
          <circle cx="32.500" cy="37.500" r="2" />
        </g>
      )}
      {sky === "storm" && <path d="M26 27l-7.500 9.500h5L21.500 45 31 33.500h-5.500L28.500 27Z" fill="#ffc247" />}
      {sky === "fog" && <path className="desk-sky-icon__fog" d="M10 15h24M15 23h25M8 31h26M16 39h18" />}
    </svg>
  );
}

const DOT_PITCH = 4;

/** The sky printed in dots. */
export function SkyDots({ sky, daylight }: { sky: Sky; daylight: boolean }) {
  const dots = useMemo(() => skyDots(sky, daylight), [sky, daylight]);
  return (
    <svg
      className="desk-dots-sky"
      viewBox={`0 0 ${DOT_COLUMNS * DOT_PITCH} ${DOT_ROWS * DOT_PITCH}`}
      aria-hidden="true"
    >
      {dots.map(({ x, y, size, lit }) => (
        <circle
          key={`${x} ${y}`}
          cx={(x + 0.5) * DOT_PITCH}
          cy={(y + 0.5) * DOT_PITCH}
          r={(size * DOT_PITCH) / 2}
          data-lit={lit || undefined}
        />
      ))}
    </svg>
  );
}
