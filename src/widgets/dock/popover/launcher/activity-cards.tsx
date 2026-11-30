import { BatteryCharging, BatteryHigh, Cpu, Play, SquaresFour, Timer } from "@phosphor-icons/react";
import { useEffect, useState, type ReactNode } from "react";

import { useI18n } from "../../../../i18n/i18n-context";
import { backend, BACKEND_EVENTS } from "../../../../shared/backend";
import type { DesktopsGlance, SystemGlance, TimerSnapshot } from "../../../../shared/types";
import { useBackendEvent } from "../../../../shared/use-backend-event";
import { failed } from "./launcher-actions";
import { useTilt } from "./use-tilt";

const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;
const TICK_MS = 1000;

/** "3 h", "2 j" / "2 days": the largest unit that fits, in the user's language. */
function formatDuration(minutes: number, locale: string): string {
  const [value, unit] =
    minutes >= 2 * MINUTES_PER_DAY
      ? [Math.floor(minutes / MINUTES_PER_DAY), "day"]
      : minutes >= MINUTES_PER_HOUR
        ? [Math.floor(minutes / MINUTES_PER_HOUR), "hour"]
        : [Math.max(1, minutes), "minute"];
  return new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "short" }).format(value);
}

/** "18:42": minutes and seconds left. */
function formatCountdown(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

interface ActivityCardProps {
  className: string;
  label: string;
  onClick: () => void;
  children: ReactNode;
}

/** A glass card of the activity row: leans toward the pointer, opens something on click. */
function ActivityCard({ className, label, onClick, children }: ActivityCardProps) {
  const ref = useTilt<HTMLButtonElement>();
  return (
    <button ref={ref} type="button" className={`launcher-activity ${className}`} aria-label={label} onClick={onClick}>
      <span className="launcher-activity__glare" aria-hidden="true" />
      {children}
    </button>
  );
}

/** The timer as the notch has it, ticking while it runs. */
function useTimer(): TimerSnapshot | null {
  const [timer, setTimer] = useState<TimerSnapshot | null>(null);
  const [, setTick] = useState(0);
  useEffect(() => {
    backend.timerState().then(setTimer).catch(failed("read the timer"));
  }, []);
  useBackendEvent<TimerSnapshot>(BACKEND_EVENTS.timerState, setTimer);
  const running = timer?.status === "running";
  useEffect(() => {
    if (!running) return;
    const interval = window.setInterval(() => setTick((tick) => tick + 1), TICK_MS);
    return () => window.clearInterval(interval);
  }, [running]);
  return timer;
}

function remainingOf(timer: TimerSnapshot): number {
  return timer.status === "running" && timer.endsAtMs !== null ? timer.endsAtMs - Date.now() : timer.remainingMs;
}

/** `focusMinutes`: the Pomodoro focus period from the timer's settings. */
export function FocusCard({ focusMinutes }: { focusMinutes: number }) {
  const { t, locale } = useI18n();
  const timer = useTimer();
  const active = timer !== null && timer.status !== "idle";
  // The timer's own event brings the new face; a running session is left alone.
  const start = () => {
    if (!active) backend.timerCommand({ type: "startPomodoro" }).catch(failed("start a focus session"));
  };
  const left = active ? formatCountdown(remainingOf(timer)) : null;
  return (
    <ActivityCard className="launcher-activity--focus" label={t("launcher.focus.start")} onClick={start}>
      <span className="launcher-activity__head">
        <Timer size={16} weight="duotone" />
        {t("launcher.focus")}
      </span>
      {left ? (
        <>
          <span className="launcher-activity__value launcher-activity__value--clock">{left}</span>
          <span className="launcher-activity__note">
            {t(timer?.status === "paused" ? "launcher.focus.paused" : "launcher.focus.left", { time: left })}
          </span>
        </>
      ) : (
        <>
          <span className="launcher-activity__value">{formatDuration(focusMinutes, locale)}</span>
          <span className="launcher-activity__note">
            {t("launcher.focus.text", { duration: formatDuration(focusMinutes, locale) })}
          </span>
          <span className="launcher-activity__play" aria-hidden="true">
            <Play size={13} weight="fill" />
          </span>
        </>
      )}
    </ActivityCard>
  );
}

function Meter({ label, value, tone }: { label: string; value: number; tone?: "accent" | "plain" }) {
  const { locale } = useI18n();
  const share = Math.min(100, Math.max(0, value)) / 100;
  return (
    <span className="launcher-meter" data-tone={tone ?? "plain"}>
      <span className="launcher-meter__label">
        <span>{label}</span>
        <span className="launcher-meter__value">
          {new Intl.NumberFormat(locale, { style: "percent" }).format(share)}
        </span>
      </span>
      <span className="launcher-meter__track">
        <span className="launcher-meter__fill" style={{ transform: `scaleX(${share})` }} />
      </span>
    </span>
  );
}

export function PcCard({ system }: { system: SystemGlance }) {
  const { t, locale } = useI18n();
  const { battery, memoryPercent } = system;
  const BatteryGlyph = battery?.charging ? BatteryCharging : BatteryHigh;
  return (
    <ActivityCard
      className="launcher-activity--pc"
      label={t("launcher.pc")}
      onClick={() => backend.dockStartAction("system").catch(failed("open the system settings"))}
    >
      <span className="launcher-activity__head">
        {battery ? <BatteryGlyph size={16} weight="duotone" /> : <Cpu size={16} weight="duotone" />}
        {t("launcher.pc")}
      </span>
      <span className="launcher-activity__meters">
        {battery && (
          <Meter
            label={battery.charging ? t("launcher.battery.charging") : t("launcher.battery")}
            value={battery.percent}
            tone="accent"
          />
        )}
        {memoryPercent !== null && <Meter label={t("launcher.memory")} value={memoryPercent} />}
      </span>
      <span className="launcher-activity__note">
        {t("launcher.uptime", { time: formatDuration(system.uptimeMinutes, locale) })}
      </span>
    </ActivityCard>
  );
}

export function DesktopCard({ desktops }: { desktops: DesktopsGlance }) {
  const { t } = useI18n();
  const position = { current: String(desktops.current + 1), count: String(desktops.count) };
  const name = desktops.currentName ?? t("dockDesktops.default", { number: position.current });
  return (
    <ActivityCard
      className="launcher-activity--desktop"
      label={t("dockDesktops.taskView")}
      onClick={() => backend.dockTaskView().catch(failed("open Task View"))}
    >
      <span className="launcher-activity__head">
        <SquaresFour size={16} weight="duotone" />
        {t("launcher.desktop")}
      </span>
      <span className="launcher-activity__value launcher-activity__value--name">{name}</span>
      <span className="launcher-activity__note">{t("launcher.desktop.position", position)}</span>
      <span className="launcher-desktop-dots" aria-hidden="true">
        {Array.from({ length: Math.min(desktops.count, 8) }, (_, index) => (
          <span key={index} data-current={index === desktops.current} />
        ))}
      </span>
    </ActivityCard>
  );
}
