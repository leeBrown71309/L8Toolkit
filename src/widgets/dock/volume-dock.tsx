import { SpeakerHigh, SpeakerLow, SpeakerNone, SpeakerX } from "@phosphor-icons/react";
import type { CSSProperties } from "react";

import { useI18n } from "../../i18n/i18n-context";
import type { VolumeView } from "./use-wheel-volume";

import "./volume-dock.css";

/** Below this, the speaker shows one wave instead of two. */
const LOW_VOLUME = 0.34;
/** From this level, the fill reaches the speaker at the bar's left end. */
const ICON_COVERED_LEVEL = 0.12;
/** From this level, the fill reaches the percentage at the bar's right end. */
const VALUE_COVERED_LEVEL = 0.8;

function SpeakerGlyph({ level, muted }: { level: number; muted: boolean }) {
  if (muted) return <SpeakerX size={14} weight="fill" />;
  if (level === 0) return <SpeakerNone size={14} weight="fill" />;
  if (level < LOW_VOLUME) return <SpeakerLow size={14} weight="fill" />;
  return <SpeakerHigh size={14} weight="fill" />;
}

interface VolumeDockProps {
  volume: VolumeView | null;
  /** The level in numbers at the bar's right end (a setting). */
  showPercent: boolean;
}

/**
 * The volume bar inside the small dock that rises out of the middle of the
 * dock while the wheel turns the volume (the outline is the dock's own, see
 * dock.css). Like the status area's gauge: the speaker at the left, the
 * level at the right, each turning dark once the fill covers it.
 */
export function VolumeDock({ volume, showPercent }: VolumeDockProps) {
  const { t, locale } = useI18n();
  const level = volume?.level ?? 0;
  const muted = volume?.muted ?? false;
  const shown = muted ? 0 : level;
  const percent = new Intl.NumberFormat(locale, { style: "percent" }).format(level);
  const covered = (from: number) => (shown >= from ? true : undefined);
  const style = { "--volume-level": String(shown) } as CSSProperties;
  return (
    <div
      className="dock-volume"
      data-visible={Boolean(volume?.visible)}
      data-muted={muted}
      style={style}
      role="status"
      aria-live="polite"
      aria-label={t("dock.volume", { level: muted ? t("status.sound.muted") : percent })}
    >
      <div className="dock-volume__content" aria-hidden="true">
        <span className="dock-volume__track">
          <span className="dock-volume__fill" />
          <span className="dock-volume__labels">
            <span className="dock-volume__glyph" data-covered={covered(ICON_COVERED_LEVEL)}>
              <SpeakerGlyph level={level} muted={muted} />
            </span>
            {showPercent && (
              <span className="dock-volume__value" data-covered={covered(VALUE_COVERED_LEVEL)}>
                {muted ? t("status.sound.muted") : percent}
              </span>
            )}
          </span>
        </span>
      </div>
    </div>
  );
}
