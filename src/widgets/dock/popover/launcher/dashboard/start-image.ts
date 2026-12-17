import { useEffect, useState } from "react";

import { backend } from "../../../../../shared/backend";
import type { StartImageFile } from "../../../../../shared/types";
import { transparentMargins } from "./picture-bounds";

/** The figure's margins are measured on a copy this small: one read of it is free. */
const MEASURE_SIZE = 240;
/** The still copy of a moving picture, for the settings' small preview. */
const STILL_SIZE = 600;

/** The picture, with what is needed to lay it out. */
export interface Picture {
  source: string;
  animated: boolean;
  /** Width over height of what is drawn, without the empty margins. */
  ratio: number;
  /** CSS `object-view-box` leaving the empty margins out; null to show it whole. */
  viewBox: string | null;
  /** Its first frame: the picture itself, unless it moves. */
  still: string;
}

interface Drawing {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
}

/** Draws the picture (its first frame) at most `size` pixels wide and high. */
function drawSmall(image: HTMLImageElement, size: number): Drawing {
  const shrink = Math.min(1, size / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * shrink));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * shrink));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("No canvas to measure the picture with");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

async function prepare({ source, animated }: StartImageFile): Promise<Picture> {
  // Never in the page: a picture that moves does not play here.
  const image = new Image();
  image.src = source;
  await image.decode();
  const whole = { source, animated, ratio: image.naturalWidth / image.naturalHeight, viewBox: null };
  // The figure may move into its margins later on: they are left alone.
  if (animated) return { ...whole, still: drawSmall(image, STILL_SIZE).canvas.toDataURL() };
  const { canvas, context } = drawSmall(image, MEASURE_SIZE);
  const margins = transparentMargins(
    context.getImageData(0, 0, canvas.width, canvas.height).data,
    canvas.width,
    canvas.height,
  );
  if (!margins) return { ...whole, still: source };
  const { top, right, bottom, left } = margins;
  const percent = (share: number) => `${(share * 100).toFixed(2)}%`;
  return {
    ...whole,
    ratio: (whole.ratio * (1 - left - right)) / (1 - top - bottom),
    viewBox: `inset(${[top, right, bottom, left].map(percent).join(" ")})`,
    still: source,
  };
}

/** The last picture read: the Start panel opens many times with the same one. */
let kept: { path: string; picture: Promise<Picture> } | null = null;

/** Reads the picture of the settings, once per path; a failure is tried again next time. */
export function loadStartImage(path: string): Promise<Picture> {
  if (kept?.path === path) return kept.picture;
  const picture = backend.startImage(path).then(prepare);
  kept = { path, picture };
  picture.catch(() => {
    if (kept?.picture === picture) kept = null;
  });
  return picture;
}

export type StartImageState =
  | { state: "loading" | "none" | "failed"; picture: null }
  | { state: "ready"; picture: Picture };

export function useStartImage(path: string | null): StartImageState {
  const [image, setImage] = useState<StartImageState>({ state: path ? "loading" : "none", picture: null });
  useEffect(() => {
    if (!path) {
      setImage({ state: "none", picture: null });
      return;
    }
    let alive = true;
    loadStartImage(path)
      .then((picture) => {
        if (alive) setImage({ state: "ready", picture });
      })
      .catch((error: unknown) => {
        console.error("Cannot read the Start picture", error);
        if (alive) setImage({ state: "failed", picture: null });
      });
    return () => {
      alive = false;
    };
  }, [path]);
  return image;
}
