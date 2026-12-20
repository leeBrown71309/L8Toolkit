import { ArrowUpRight, CaretDown } from "@phosphor-icons/react";
import { useState, type CSSProperties, type ReactNode } from "react";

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

const DISCLOSURE_STORAGE_PREFIX = "l8.statusArea.open.";

/** Whether a section was left open, remembered on this PC (a convenience, not a setting). */
function useRemembered(id: string, initial: boolean): [boolean, (open: boolean) => void] {
  const key = DISCLOSURE_STORAGE_PREFIX + id;
  const [open, setOpen] = useState(() => {
    try {
      const stored = localStorage.getItem(key);
      return stored === null ? initial : stored === "true";
    } catch {
      return initial;
    }
  });
  const remember = (next: boolean) => {
    setOpen(next);
    try {
      localStorage.setItem(key, String(next));
    } catch (error) {
      console.warn("Cannot remember the section's state", error);
    }
  };
  return [open, remember];
}

interface DisclosureProps {
  /** Remembers the section's state under this name. */
  id: string;
  /** The header: what the section holds, or what is chosen in it. */
  label: ReactNode;
  /** Shown at the header's end (a count, a value). */
  aside?: ReactNode;
  initiallyOpen?: boolean;
  children: ReactNode;
}

/**
 * A section the user folds or unfolds. Its content fades in where it lands;
 * the panel's shape follows its new height (the shape morphs, not the content).
 */
export function Disclosure({ id, label, aside, initiallyOpen = false, children }: DisclosureProps) {
  const [open, setOpen] = useRemembered(id, initiallyOpen);
  return (
    <div className="disclosure" data-open={open}>
      <button type="button" className="disclosure__header" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="disclosure__label">{label}</span>
        {aside && <span className="disclosure__aside">{aside}</span>}
        <CaretDown size={12} weight="bold" className="disclosure__caret" aria-hidden="true" />
      </button>
      {open && <div className="disclosure__content">{children}</div>}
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

/**
 * A solid triangle with rounded corners, pointing to the pill's next page or
 * back to the previous one. Icon sets only offer sharp ones: the stroke, as
 * thick as the corners are round, softens them.
 */
export function PageArrow({ direction }: { direction: "next" | "previous" }) {
  return (
    <svg
      className="page-arrow"
      data-direction={direction}
      width={16}
      height={16}
      viewBox="0 0 16 16"
      aria-hidden="true"
    >
      <path d="M6 4 L11.5 8 L6 12 Z" fill="currentColor" stroke="currentColor" strokeWidth={2.4} strokeLinejoin="round" />
    </svg>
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
