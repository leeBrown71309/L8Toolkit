import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/** The glass that shows the frosted screen behind it (Mica, Acrylic). */
const GLASS_SELECTOR =
  ".launcher-panel, .launcher-bar, .launcher-glass, .launcher-orb:not(.launcher-orb--avatar), .launcher-satellite";

/**
 * The screen behind the stage, lightly blurred by Rust; fades in once
 * decoded. A new image is a new element (keyed by its caller), so "ready"
 * never carries over, and an image already decoded when mounted counts.
 */
export function StageBackdrop({ source }: { source: string }) {
  const [ready, setReady] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (imageRef.current?.complete) setReady(true);
  }, []);
  return (
    <img
      ref={imageRef}
      className="launcher-stage__backdrop"
      src={source}
      alt=""
      draggable={false}
      data-ready={ready}
      onLoad={() => setReady(true)}
    />
  );
}

/** Position of an element inside `root`, from layout (transforms ignored: the drift and entrance). */
function offsetWithin(element: HTMLElement, root: HTMLElement): { x: number; y: number } {
  let x = 0;
  let y = 0;
  let node: HTMLElement | null = element;
  while (node && node !== root) {
    x += node.offsetLeft;
    y += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  return { x, y };
}

/**
 * Lines the frosted screen up behind each piece of glass, so the glass looks
 * like it blurs what is really behind it, without a `backdrop-filter`
 * (which would blur again at every frame of the drift). The frost image is
 * set once on the stage; each piece only gets its offset (`--frost-x/y`)
 * and the screen size in its own zoomed space (`--frost-w/h`).
 */
export function useFrostAlignment(stageRef: RefObject<HTMLElement | null>, frost: string | null, layoutKey: string) {
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const scene = stage?.querySelector<HTMLElement>(".launcher-scene");
    if (!stage || !scene || !frost) return;
    stage.style.setProperty("--frost", `url("${frost}")`);

    const align = () => {
      const sceneBox = scene.getBoundingClientRect();
      // The scene is zoomed out on small screens: work in its own pixels.
      const zoom = scene.offsetWidth > 0 ? sceneBox.width / scene.offsetWidth : 1;
      for (const glass of scene.querySelectorAll<HTMLElement>(GLASS_SELECTOR)) {
        const { x, y } = offsetWithin(glass, scene);
        glass.style.setProperty("--frost-x", `${sceneBox.left / zoom + x}px`);
        glass.style.setProperty("--frost-y", `${sceneBox.top / zoom + y}px`);
        glass.style.setProperty("--frost-w", `${window.innerWidth / zoom}px`);
        glass.style.setProperty("--frost-h", `${window.innerHeight / zoom}px`);
      }
    };
    align();
    window.addEventListener("resize", align);
    return () => window.removeEventListener("resize", align);
  }, [stageRef, frost, layoutKey]);
}
