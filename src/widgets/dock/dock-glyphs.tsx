/**
 * The dock's two system marks, drawn in Start's language (see StartGlyph in
 * dock-app.tsx): filled panels with shapes cut into them, and small orbs
 * that answer the pointer in the accent. Colors and motion live in dock.css
 * (`.dock-glyph`).
 */

/**
 * Desktops: a screen in front of another one, with a small satellite. On
 * hover the screen behind slides out and the satellite lights up.
 */
export function DesktopsGlyph() {
  return (
    <svg className="dock-glyph" width="21" height="21" viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        {/* The front screen's outline, cut out of the one behind. */}
        <mask id="desktops-glyph-gap">
          <rect width="24" height="24" fill="#fff" />
          <rect x="1.2" y="6.7" width="18.1" height="15.6" rx="5.2" fill="#000" />
        </mask>
        {/* A small base line, as the dock has. */}
        <mask id="desktops-glyph-base">
          <rect width="24" height="24" fill="#fff" />
          <rect x="7.2" y="16.6" width="5.6" height="1.9" rx="0.95" fill="#000" />
        </mask>
      </defs>
      <rect
        className="dock-glyph__back"
        x="8"
        y="3"
        width="13.5"
        height="10.5"
        rx="3.4"
        mask="url(#desktops-glyph-gap)"
      />
      <rect
        className="dock-glyph__front"
        x="3"
        y="8.5"
        width="14.2"
        height="11.8"
        rx="3.6"
        mask="url(#desktops-glyph-base)"
      />
      <circle className="dock-glyph__orb dock-glyph__orb--desktops" cx="20.2" cy="19.2" r="1.7" />
    </svg>
  );
}

/**
 * Settings: a panel with two sliders cut into it. On hover the knobs cross
 * to each other's side and light up.
 */
export function SettingsGlyph() {
  return (
    <svg className="dock-glyph" width="21" height="21" viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <mask id="settings-glyph-tracks">
          <rect width="24" height="24" fill="#fff" />
          <rect x="6.5" y="6.6" width="11" height="4.2" rx="2.1" fill="#000" />
          <rect x="6.5" y="13.2" width="11" height="4.2" rx="2.1" fill="#000" />
        </mask>
      </defs>
      <rect x="3.5" y="3.5" width="17" height="17" rx="5.2" mask="url(#settings-glyph-tracks)" />
      <circle className="dock-glyph__knob dock-glyph__knob--top" cx="9.4" cy="8.7" r="1.6" />
      <circle className="dock-glyph__knob dock-glyph__knob--bottom" cx="14.6" cy="15.3" r="1.6" />
    </svg>
  );
}
