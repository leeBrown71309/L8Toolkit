import { useEffect, useRef, useState } from "react";

import { normalizeHex } from "../../shared/color";

/** A color is saved this long after the last change: a drag in the picker sends dozens. */
const COMMIT_DELAY_MS = 160;

interface ColorFieldProps {
  label: string;
  /** The color shown, #rrggbb. */
  value: string;
  disabled?: boolean;
  onChange: (hex: string) => void;
}

/** A color picker next to a box for its code (#rrggbb), both editing the same color. */
export function ColorField({ label, value, disabled, onChange }: ColorFieldProps) {
  const [text, setText] = useState(value);
  const timerRef = useRef<number | undefined>(undefined);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // The color changed elsewhere (a palette, another field): show it.
  useEffect(() => {
    setText(value);
  }, [value]);
  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const commitSoon = (hex: string) => {
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => onChangeRef.current(hex), COMMIT_DELAY_MS);
  };

  const handleText = (next: string) => {
    setText(next);
    const hex = normalizeHex(next);
    // Saved once it reads as a whole color, not while it is being typed.
    if (hex && next.replace("#", "").length === 6) commitSoon(hex);
  };

  return (
    <div className="color-field" data-disabled={disabled || undefined}>
      <input
        type="color"
        className="color-field__picker"
        aria-label={label}
        value={normalizeHex(value) ?? "#000000"}
        disabled={disabled}
        onChange={(event) => commitSoon(event.target.value)}
      />
      <input
        type="text"
        className="color-field__code"
        aria-label={label}
        value={text}
        maxLength={7}
        spellCheck={false}
        autoComplete="off"
        disabled={disabled}
        onChange={(event) => handleText(event.target.value)}
        onBlur={() => setText(normalizeHex(text) ?? value)}
      />
    </div>
  );
}
