import {
  CircleHalf,
  DotsThree,
  Laptop,
  LinkSimple,
  Monitor,
  Moon,
  SpeakerHigh,
  SpeakerSlash,
  Sun,
} from "@phosphor-icons/react";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { useI18n } from "../../i18n/i18n-context";
import { backend } from "../../shared/backend";
import type { DisplayControl, DisplaysSettings, DisplayView } from "../../shared/types";
import { inputCode, inputName } from "./input-labels";
import { useWheelLevel } from "./use-wheel-level";

import "./displays-panel.css";

interface DisplaysPanelProps {
  displays: DisplayView[];
  settings: DisplaysSettings;
  isActive: boolean;
  onSetValue: (id: string, control: DisplayControl, value: number) => void;
  /** Turns linked brightness on or off (a setting, kept at hand here). */
  onToggleLink: () => void;
  onClose: (restoreFocus: boolean) => void;
  onEngaged: () => void;
}

/**
 * The Displays tab: one quiet row per screen with its brightness. Contrast,
 * volume and the input source stay behind "⋯", only for screens that have
 * them; everything else lives in Settings › Displays. The mouse wheel over a
 * line changes its level.
 */
export function DisplaysPanel({ displays, settings, isActive, onSetValue, onToggleLink, onClose, onEngaged }: DisplaysPanelProps) {
  const { t } = useI18n();
  const rootRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  // Opening the tab lists the screens again (one may have been plugged in)
  // and reads their settings.
  useEffect(() => {
    if (!isActive) return;
    rootRef.current?.focus({ preventScroll: true });
    backend.displaysRefresh().catch((error: unknown) => console.error("Cannot refresh the displays", error));
  }, [isActive]);

  // Linking only means something with two screens whose brightness can change.
  const canLink = displays.filter((display) => display.status === "ready" && display.brightness !== null).length > 1;
  const linked = settings.linkBrightness
    ? displays.filter((display) => display.brightness !== null && !settings.unlinked.includes(display.id)).map(({ id }) => id)
    : [];

  const setValue = (display: DisplayView, control: DisplayControl, value: number) => {
    onEngaged();
    const targets = control === "brightness" && linked.includes(display.id) ? linked : [display.id];
    for (const id of targets) onSetValue(id, control, value);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    onEngaged();
    if (event.key === "Escape") {
      event.preventDefault();
      onClose(true);
    }
  };

  return (
    <div ref={rootRef} className="displays" tabIndex={-1} onKeyDown={handleKeyDown}>
      <div className="displays__bar">
        {canLink && (
          <button
            type="button"
            className="displays__pill"
            aria-pressed={settings.linkBrightness}
            title={t("displays.link.hint")}
            onClick={() => {
              onEngaged();
              onToggleLink();
            }}
          >
            <LinkSimple size={12} weight="bold" />
            {t("displays.link")}
          </button>
        )}
        <button
          type="button"
          className="displays__pill displays__pill--end"
          onClick={() => {
            onEngaged();
            backend.displaysTurnOff().catch((error: unknown) => console.error("Cannot turn the screens off", error));
          }}
        >
          <Moon size={12} weight="bold" />
          {t("displays.turnOff")}
        </button>
      </div>
      {displays.length === 0 ? (
        <p className="displays__searching">{t("displays.searching")}</p>
      ) : (
        <ul className="displays__list" aria-label={t("displays.list")}>
          {displays.map((display) => (
            <DisplayRow
              key={display.id}
              display={display}
              expanded={expanded === display.id}
              onToggle={() => setExpanded((current) => (current === display.id ? null : display.id))}
              onSetValue={(control, value) => setValue(display, control, value)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

interface DisplayRowProps {
  display: DisplayView;
  expanded: boolean;
  onToggle: () => void;
  onSetValue: (control: DisplayControl, value: number) => void;
}

function DisplayRow({ display, expanded, onToggle, onSetValue }: DisplayRowProps) {
  const { t } = useI18n();
  const mainRef = useRef<HTMLDivElement>(null);
  const name = display.name || t(display.internal ? "displays.builtIn" : "displays.unnamed");
  const hasMore = display.contrast !== null || display.volume !== null || display.inputs.length > 1;
  const Icon = display.internal ? Laptop : Monitor;

  return (
    <li className="display-row" data-status={display.status} data-expanded={expanded}>
      <div ref={mainRef} className="display-row__main">
        <span className="display-row__icon" aria-hidden="true">
          <Icon size={16} />
        </span>
        <span className="display-row__name" title={name}>
          {name}
        </span>
        {display.status === "ready" && display.brightness !== null ? (
          <Level
            icon={<Sun size={13} weight="bold" />}
            label={t("displays.brightness", { name })}
            value={display.brightness}
            wheelArea={mainRef}
            onChange={(value) => onSetValue("brightness", value)}
          />
        ) : (
          <span className="display-row__note">{statusNote(display, t)}</span>
        )}
        {hasMore && display.status === "ready" ? (
          <button
            type="button"
            className="display-row__more"
            aria-expanded={expanded}
            aria-label={t("displays.more", { name })}
            title={t("displays.more", { name })}
            onClick={onToggle}
          >
            <DotsThree size={16} weight="bold" />
          </button>
        ) : (
          <span className="display-row__more-gap" aria-hidden="true" />
        )}
      </div>
      {expanded && hasMore && <DisplayExtras display={display} name={name} onSetValue={onSetValue} />}
    </li>
  );
}

function statusNote(display: DisplayView, t: ReturnType<typeof useI18n>["t"]): string {
  if (display.status === "probing") return t("displays.status.probing");
  if (display.status === "blocked") return t("displays.status.blocked");
  return t(display.internal ? "displays.status.noBrightness" : "displays.status.unsupported");
}

function DisplayExtras({ display, name, onSetValue }: { display: DisplayView; name: string; onSetValue: DisplayRowProps["onSetValue"] }) {
  const { t } = useI18n();
  const contrastRef = useRef<HTMLDivElement>(null);
  const volumeRef = useRef<HTMLDivElement>(null);
  return (
    <div className="display-row__extras">
      {display.contrast !== null && (
        <div ref={contrastRef} className="display-row__extra">
          <span className="display-row__extra-label">{t("displays.contrast.label")}</span>
          <Level
            icon={<CircleHalf size={13} weight="bold" />}
            label={t("displays.contrast", { name })}
            value={display.contrast}
            wheelArea={contrastRef}
            onChange={(value) => onSetValue("contrast", value)}
          />
          <span className="display-row__more-gap" aria-hidden="true" />
        </div>
      )}
      {display.volume !== null && (
        <div ref={volumeRef} className="display-row__extra">
          <span className="display-row__extra-label">{t("displays.volume.label")}</span>
          <Level
            icon={<SpeakerHigh size={13} weight="bold" />}
            label={t("displays.volume", { name })}
            value={display.volume}
            wheelArea={volumeRef}
            onChange={(value) => onSetValue("volume", value)}
          />
          {display.muted !== null ? (
            <button
              type="button"
              className="display-row__more"
              aria-pressed={display.muted}
              aria-label={t(display.muted ? "displays.unmute" : "displays.mute")}
              title={t(display.muted ? "displays.unmute" : "displays.mute")}
              onClick={() => onSetValue("mute", display.muted ? 0 : 1)}
            >
              {display.muted ? <SpeakerSlash size={14} weight="bold" /> : <SpeakerHigh size={14} weight="bold" />}
            </button>
          ) : (
            <span className="display-row__more-gap" aria-hidden="true" />
          )}
        </div>
      )}
      {display.inputs.length > 1 && <InputChoice display={display} onSetValue={onSetValue} />}
    </div>
  );
}

/**
 * Input sources as chips. Switching away from this PC's input blanks the
 * screen for it, so the choice is confirmed in place first.
 */
function InputChoice({ display, onSetValue }: { display: DisplayView; onSetValue: DisplayRowProps["onSetValue"] }) {
  const { t } = useI18n();
  const [pending, setPending] = useState<number | null>(null);
  const label = (value: number) => inputName(value) ?? t("displays.input.other", { code: inputCode(value) });

  return (
    <div className="display-row__extra display-row__extra--input">
      <span className="display-row__extra-label">{t("displays.input.label")}</span>
      {pending === null ? (
        <div className="display-inputs" role="radiogroup" aria-label={t("displays.input.label")}>
          {display.inputs.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={display.input === value}
              className="display-input"
              onClick={() => {
                if (display.input !== value) setPending(value);
              }}
            >
              {label(value)}
            </button>
          ))}
        </div>
      ) : (
        <div className="display-confirm" role="alert">
          <span className="display-confirm__text">{t("displays.input.confirm", { input: label(pending) })}</span>
          <button
            type="button"
            className="display-confirm__go"
            onClick={() => {
              onSetValue("input", pending);
              setPending(null);
            }}
          >
            {t("displays.input.switch")}
          </button>
          <button type="button" className="display-confirm__cancel" onClick={() => setPending(null)}>
            {t("displays.input.cancel")}
          </button>
        </div>
      )}
    </div>
  );
}

export interface LevelProps {
  icon: ReactNode;
  label: string;
  value: number;
  /** Where the mouse wheel changes the level. None: the wheel scrolls the page. */
  wheelArea?: RefObject<HTMLElement | null>;
  onChange: (value: number) => void;
}

/** A 0-100 % slider; keeps the dragged value while settings arrive meanwhile. */
export function Level({ icon, label, value, wheelArea, onChange }: LevelProps) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value;
  const handleInput = (event: ChangeEvent<HTMLInputElement>) => {
    const next = Number(event.target.value);
    setDraft(next);
    onChange(next);
  };
  const release = () => setDraft(null);
  useWheelLevel(wheelArea, shown, (next) => {
    release();
    onChange(next);
  });

  return (
    <span className="display-level">
      <span className="display-level__icon" aria-hidden="true">
        {icon}
      </span>
      <input
        type="range"
        className="display-level__slider"
        min={0}
        max={100}
        step={1}
        value={shown}
        aria-label={label}
        aria-valuetext={`${shown} %`}
        style={{ "--level": `${shown}%` } as CSSProperties}
        onChange={handleInput}
        onPointerUp={release}
        onKeyUp={release}
        onBlur={release}
      />
      <span className="display-level__value">{shown}%</span>
    </span>
  );
}
