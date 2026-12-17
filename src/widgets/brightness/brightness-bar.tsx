import { Sun, SunDim } from "@phosphor-icons/react";
import { useRef, type CSSProperties } from "react";

import { useI18n } from "../../i18n/i18n-context";

import "./brightness-bar.css";

/** Notch width for the bar, in CSS pixels. */
export const BRIGHTNESS_BAR_WIDTH = 236;
/** Below this, a dimmer sun. */
const LOW_BRIGHTNESS = 0.34;
/** From this level, the fill reaches the sun at the bar's left end. */
const ICON_COVERED_LEVEL = 0.12;
/** From this level, the fill reaches the percentage at the bar's right end. */
const VALUE_COVERED_LEVEL = 0.8;

export interface BrightnessView {
  /** 0 to 1. */
  level: number;
  visible: boolean;
}

/**
 * The built-in screen's brightness, drawn inside the notch while it changes:
 * the dock's volume bar, with a sun (see volume-dock.tsx). While the notch
 * folds back, the last level stays so it fades out with it.
 */
export function BrightnessBar({ brightness }: { brightness: BrightnessView | null }) {
  const { t, locale } = useI18n();
  const lastLevel = useRef(0);
  if (brightness?.visible) lastLevel.current = brightness.level;
  const level = lastLevel.current;
  const visible = Boolean(brightness?.visible);
  const percent = new Intl.NumberFormat(locale, { style: "percent" }).format(level);
  const covered = (from: number) => (level >= from ? true : undefined);
  const style = { "--brightness-level": String(level) } as CSSProperties;
  return (
    <div
      className="brightness-bar"
      data-visible={visible}
      style={style}
      role="status"
      aria-live="polite"
      aria-label={t("notch.brightness", { level: percent })}
    >
      <div className="brightness-bar__content" aria-hidden="true">
        <span className="brightness-bar__track">
          <span className="brightness-bar__fill" />
          <span className="brightness-bar__labels">
            <span className="brightness-bar__glyph" data-covered={covered(ICON_COVERED_LEVEL)}>
              {level < LOW_BRIGHTNESS ? <SunDim size={14} weight="fill" /> : <Sun size={14} weight="fill" />}
            </span>
            <span className="brightness-bar__value" data-covered={covered(VALUE_COVERED_LEVEL)}>
              {percent}
            </span>
          </span>
        </span>
      </div>
    </div>
  );
}
