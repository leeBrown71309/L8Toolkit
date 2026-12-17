import type { CSSProperties } from "react";

import type { Picture } from "./start-image";

import "./start-picture.css";

interface StartPictureProps {
  picture: Picture;
  /** Percent of what fits the panel. */
  scale: number;
  /** Its first frame only, where it must not move (the settings). */
  still?: boolean;
}

/**
 * The user's picture: it stands on the panel's lower edge, behind everything
 * else, and comes out of the frame by its top. A moving one plays as long as
 * this is on the page, so only while the Start panel is open: closed, the
 * panel is taken off the page, and nothing is left to animate.
 */
export function StartPicture({ picture, scale, still = false }: StartPictureProps) {
  const style = {
    "--picture-ratio": picture.ratio,
    "--picture-scale": scale / 100,
    objectViewBox: picture.viewBox ?? undefined,
  } as CSSProperties;
  return (
    <div className="start-picture" data-animated={(picture.animated && !still) || undefined} aria-hidden="true">
      <img
        className="start-picture__image"
        src={still ? picture.still : picture.source}
        style={style}
        alt=""
        draggable={false}
      />
    </div>
  );
}
