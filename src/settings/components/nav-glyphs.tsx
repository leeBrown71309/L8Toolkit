/*
 * Glyphs Phosphor does not have, drawn in its "regular" style (256 grid,
 * 16px strokes, round joins) so they sit next to its icons unnoticed.
 */

interface GlyphProps {
  size?: number;
}

/** A screen with the notch hanging from its top edge. */
export function NotchGlyph({ size = 16 }: GlyphProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="none" aria-hidden="true">
      <rect x="32" y="48" width="192" height="160" rx="16" stroke="currentColor" strokeWidth="16" strokeLinejoin="round" />
      <path d="M92 48v14a18 18 0 0 0 18 18h36a18 18 0 0 0 18-18V48" fill="currentColor" />
    </svg>
  );
}

/** A screen with a small pill hanging in its top-right corner. */
export function StatusGlyph({ size = 16 }: GlyphProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="none" aria-hidden="true">
      <rect x="32" y="48" width="192" height="160" rx="16" stroke="currentColor" strokeWidth="16" strokeLinejoin="round" />
      <path d="M124 48c8 0 10 4 10 10s4 16 16 16h40c8 0 12-6 12-14V48" fill="currentColor" />
    </svg>
  );
}

/** A screen with widgets of several sizes on it. */
export function DesktopGlyph({ size = 16 }: GlyphProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="none" aria-hidden="true">
      <rect x="32" y="48" width="192" height="160" rx="16" stroke="currentColor" strokeWidth="16" strokeLinejoin="round" />
      <rect x="64" y="80" width="60" height="96" rx="12" fill="currentColor" />
      <rect x="140" y="80" width="52" height="40" rx="12" fill="currentColor" />
    </svg>
  );
}

/** A screen with a dock of app icons resting on its bottom edge. */
export function DockGlyph({ size = 16 }: GlyphProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="none" aria-hidden="true">
      <rect x="32" y="48" width="192" height="160" rx="16" stroke="currentColor" strokeWidth="16" strokeLinejoin="round" />
      <rect x="68" y="160" width="120" height="28" rx="12" fill="currentColor" />
    </svg>
  );
}
