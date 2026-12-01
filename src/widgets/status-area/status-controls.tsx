import { ArrowUpRight } from "@phosphor-icons/react";
import type { CSSProperties } from "react";

import { backend } from "../../shared/backend";
import type { SystemPage } from "../../shared/types";
import { runAction } from "./use-status-area";

interface SegmentedChoiceProps<T extends string> {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}

/**
 * A row of equal choices; the highlight glides to the chosen one. Equal
 * columns keep it a pure transform (no width to animate).
 */
export function SegmentedChoice<T extends string>({ label, options, value, onChange }: SegmentedChoiceProps<T>) {
  const index = Math.max(0, options.findIndex((option) => option.value === value));
  const style = { "--count": options.length, "--index": index } as CSSProperties;
  return (
    <div className="status-segmented" role="radiogroup" aria-label={label} style={style}>
      <span className="status-segmented__thumb" aria-hidden="true" />
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          className="status-segmented__option"
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

interface StatusSwitchProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** An on/off switch; the thumb slides by transform. */
export function StatusSwitch({ label, checked, onChange }: StatusSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="status-switch"
      onClick={() => onChange(!checked)}
    >
      <span className="status-switch__thumb" />
    </button>
  );
}

/** The panel's way out to the matching page of Windows' Settings. */
export function PanelLink({ page, label }: { page: SystemPage; label: string }) {
  return (
    <button
      type="button"
      className="status-link"
      onClick={() => runAction(backend.statusAreaOpenSystemPage(page), "open Windows' settings")}
    >
      <span>{label}</span>
      <ArrowUpRight size={13} weight="bold" />
    </button>
  );
}
