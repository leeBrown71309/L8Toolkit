import { createContext, useContext, useLayoutEffect, useRef } from "react";

import "./surface.css";

/** What Mica and Acrylic let through behind the panels: the wallpaper, blurred; null for the other materials. */
export const SurfaceWallpaper = createContext<string | null>(null);

interface SurfaceProps {
  /** "rising": it comes out of the dock, joined to it by two concave fillets. */
  shape: "floating" | "rising";
  /** Another surface is right behind: a second one would show through twice. */
  hidden?: boolean;
}

/**
 * The material of what adds and edits the widgets: the dock's own (see
 * useLook in desktop-app.tsx). First child of the panel it fills.
 */
export function Surface({ shape, hidden = false }: SurfaceProps) {
  const wallpaper = useContext(SurfaceWallpaper);
  const ref = useRef<HTMLDivElement>(null);
  const wallRef = useRef<HTMLDivElement>(null);

  // The wallpaper is laid out over the whole screen: each panel shows its own part of it.
  useLayoutEffect(() => {
    const surface = ref.current;
    const panel = surface?.parentElement;
    if (!surface || !panel || !wallpaper) return;
    const place = () => {
      if (!wallRef.current) return;
      // Without the transforms of the entrance, unlike getBoundingClientRect.
      const left = panel.offsetLeft + surface.offsetLeft;
      const top = panel.offsetTop + surface.offsetTop;
      wallRef.current.style.backgroundPosition = `${-left}px ${-top}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(panel);
    return () => observer.disconnect();
  });

  return (
    <div ref={ref} className="desk-surface" data-shape={shape} data-hidden={hidden || undefined} aria-hidden="true">
      {shape === "rising" && <div className="desk-surface__rim" />}
      <div className="desk-surface__body">
        {wallpaper && (
          <div ref={wallRef} className="desk-surface__wall" style={{ backgroundImage: `url("${wallpaper}")` }} />
        )}
        <div className="desk-surface__tint" />
      </div>
    </div>
  );
}
