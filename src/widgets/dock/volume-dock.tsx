import { SpeakerHigh, SpeakerLow, SpeakerNone, SpeakerX } from "@phosphor-icons/react";
import type { CSSProperties } from "react";

import { useI18n } from "../../i18n/i18n-context";
import type { VolumeView } from "./use-wheel-volume";

import "./volume-dock.css";

/** Below this, the speaker shows one wave instead of two. */
const LOW_VOLUME = 0.34;

function SpeakerGlyph({ level, muted }: { level: number; muted: boolean }) {
  if (muted) return <SpeakerX size={15} weight="fill" />;
  if (level === 0) return <SpeakerNone size={15} weight="fill" />;
  if (level < LOW_VOLUME) return <SpeakerLow size={15} weight="fill" />;
  return <SpeakerHigh size={15} weight="fill" />;
}

/**
 * A small dock rising out of the middle of the dock while the wheel turns
 * the volume: same material, same concave shoulders, holding a horizontal
 * volume bar. It pours up out of the dock's top edge and sinks back into it.
 */
export function VolumeDock({ volume }: { volume: VolumeView | null }) {
  const { t, locale } = useI18n();
  const level = volume?.level ?? 0;
  const muted = volume?.muted ?? false;
  const percent = new Intl.NumberFormat(locale, { style: "percent" }).format(level);
  const style = { "--volume-level": String(muted ? 0 : level) } as CSSProperties;
  return (
    <div
      className="dock-volume"
      data-visible={Boolean(volume?.visible)}
      data-muted={muted}
      style={style}
      role="status"
      aria-live="polite"
      aria-label={t("dock.volume", { level: percent })}
    >
      <div className="dock-volume__rim dock-volume__clip" aria-hidden="true" />
      <div className="dock-volume__body dock-volume__clip" aria-hidden="true" />
      <div className="dock-volume__content" aria-hidden="true">
        <span className="dock-volume__track">
          <span className="dock-volume__fill" />
          <span className="dock-volume__glyph">
            <SpeakerGlyph level={level} muted={muted} />
          </span>
        </span>
      </div>
    </div>
  );
}
