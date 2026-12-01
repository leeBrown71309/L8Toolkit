import { useEffect, useRef, useState } from "react";

import type { SearchResult } from "../../../../shared/types";
import { useShellIcon } from "../../../../shared/use-shell-icon";

/** Icons a little below the fold load early, so scrolling finds them ready. */
const PRELOAD_MARGIN = "160px";

/** Starts false, turns true for good once the element nears the viewport. */
function useNearViewport(lazy: boolean) {
  const ref = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(!lazy);
  useEffect(() => {
    const element = ref.current;
    if (near || !element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      { rootMargin: PRELOAD_MARGIN },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [near]);
  return { ref, near };
}

interface ResultIconProps {
  result: SearchResult;
  size: number;
  /** Long lists (every app): read the icon only once it scrolls near. */
  lazy?: boolean;
}

/**
 * The real icon of an app or file. Until it is read, a soft tile holds its
 * place (never a letter: every app has an icon, it is just not there yet).
 */
export function ResultIcon({ result, size, lazy = false }: ResultIconProps) {
  const { ref, near } = useNearViewport(lazy);
  const icon = useShellIcon(result.iconTarget, near);
  return (
    <span ref={ref} className="launcher-icon" style={{ width: size, height: size }} aria-hidden="true">
      {icon && <img src={icon} alt="" width={size} height={size} draggable={false} />}
    </span>
  );
}
