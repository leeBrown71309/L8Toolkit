import type { CSSProperties, ReactNode } from "react";

interface ToggleProps {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

export function Toggle({ checked, label, disabled = false, onChange }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="toggle"
      onClick={() => onChange(!checked)}
    >
      <span className="toggle__thumb" />
    </button>
  );
}

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: SegmentedOption<T>[];
  onChange: (value: T) => void;
}

export function Segmented<T extends string>({ label, value, options, onChange }: SegmentedProps<T>) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          className="segmented__option"
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

interface StepperProps {
  label: string;
  value: number;
  min: number;
  max: number;
  /** Shown after the number ("min"). */
  unit?: string;
  disabled?: boolean;
  decreaseLabel: string;
  increaseLabel: string;
  onChange: (value: number) => void;
}

/** A small number with − and + buttons, for counts and durations. */
export function Stepper({ label, value, min, max, unit, disabled = false, decreaseLabel, increaseLabel, onChange }: StepperProps) {
  const set = (next: number) => onChange(Math.min(max, Math.max(min, next)));
  return (
    <div className="stepper" role="group" aria-label={label} data-disabled={disabled}>
      <button
        type="button"
        className="stepper__button"
        aria-label={`${decreaseLabel} (${label})`}
        disabled={disabled || value <= min}
        onClick={() => set(value - 1)}
      >
        −
      </button>
      <span className="stepper__value" aria-live="polite">
        {value}
        {unit && <span className="stepper__unit">{unit}</span>}
      </span>
      <button
        type="button"
        className="stepper__button"
        aria-label={`${increaseLabel} (${label})`}
        disabled={disabled || value >= max}
        onClick={() => set(value + 1)}
      >
        +
      </button>
    </div>
  );
}

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  disabled?: boolean;
  /** While it slides, for a live preview. */
  onSlide: (value: number) => void;
  /** Once let go: what gets saved. */
  onChange: (value: number) => void;
}

/** A value to find by eye, saved once the thumb is let go. */
export function Slider({ label, value, min, max, step, unit, disabled = false, onSlide, onChange }: SliderProps) {
  const text = `${value} ${unit}`;
  const commit = (event: { currentTarget: HTMLInputElement }) => onChange(Number(event.currentTarget.value));
  return (
    <span className="slider">
      <input
        type="range"
        className="slider__input"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={label}
        aria-valuetext={text}
        style={{ "--level": `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
        onChange={(event) => onSlide(Number(event.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
      />
      <span className="slider__value">{text}</span>
    </span>
  );
}

interface SelectProps<T extends string | number> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  disabled?: boolean;
  onChange: (value: T) => void;
}

/** A drop-down list, for choices too many for a segmented control. */
export function Select<T extends string | number>({ label, value, options, disabled = false, onChange }: SelectProps<T>) {
  return (
    <select
      className="select"
      aria-label={label}
      value={String(value)}
      disabled={disabled}
      onChange={(event) => {
        const chosen = options.find((option) => String(option.value) === event.target.value);
        if (chosen) onChange(chosen.value);
      }}
    >
      {options.map((option) => (
        <option key={String(option.value)} value={String(option.value)}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

interface TimeInputProps {
  label: string;
  /** Minutes after midnight. */
  minutes: number;
  disabled?: boolean;
  onChange: (minutes: number) => void;
}

/** A time of day ("20:00"), shown in the system's 12 or 24-hour format. */
export function TimeInput({ label, minutes, disabled = false, onChange }: TimeInputProps) {
  const value = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  return (
    <input
      type="time"
      className="select select--time"
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => {
        const [hours = Number.NaN, mins = Number.NaN] = event.target.value.split(":").map(Number);
        if (Number.isFinite(hours) && Number.isFinite(mins)) onChange(hours * 60 + mins);
      }}
    />
  );
}

interface SettingsGroupProps {
  title: string;
  children: ReactNode;
}

export function SettingsGroup({ title, children }: SettingsGroupProps) {
  return (
    <section className="settings-group" aria-label={title}>
      <h2 className="settings-group__title">{title}</h2>
      <div className="settings-group__rows">{children}</div>
    </section>
  );
}

interface SettingRowProps {
  label: string;
  description?: ReactNode;
  control?: ReactNode;
  children?: ReactNode;
  disabled?: boolean;
}

export function SettingRow({ label, description, control, children, disabled = false }: SettingRowProps) {
  return (
    <div className="setting-row" data-disabled={disabled}>
      <div className="setting-row__main">
        <div className="setting-row__text">
          <span className="setting-row__label">{label}</span>
          {description && <span className="setting-row__description">{description}</span>}
        </div>
        {control && <div className="setting-row__control">{control}</div>}
      </div>
      {children}
    </div>
  );
}

export function SectionHeader({ title, description }: { title: string; description: string }) {
  return (
    <header className="section-header">
      <h1 className="section-header__title">{title}</h1>
      <p className="section-header__description">{description}</p>
    </header>
  );
}
