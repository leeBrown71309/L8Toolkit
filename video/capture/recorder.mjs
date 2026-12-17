// Films the app's browser preview (`bun run dev`, http://localhost:1420) the way
// a screen recorder would: every frame Chrome paints, with its time, then one
// constant-rate video per clip. A drawn cursor shows where the "user" points.

import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";

const VIDEO_ROOT = resolve(import.meta.dirname, "..");
const FFMPEG = join(VIDEO_ROOT, "node_modules/@remotion/compositor-win32-x64-msvc/ffmpeg.exe");
const FRAMES_ROOT = join(VIDEO_ROOT, "out/frames");
const CLIPS_ROOT = join(VIDEO_ROOT, "public/clips");
export const PREVIEW_ORIGIN = "http://localhost:1420";
const OUTPUT_FPS = 60;
/**
 * The page runs this many times slower than real while it is filmed: Chrome
 * cannot encode 1080p frames fast enough for real time. Its clock (timers,
 * animation frames) and its CSS animations both slow down, so the clip, played
 * back that much faster, moves exactly like the app.
 */
const SLOW_MOTION = 4;
/** One step of the page's time, in milliseconds of the app's time. */
const TIME_STEP = 16;
/** The last painted frame stays this long at the end of a clip. */
const TAIL_SECONDS = 0.4;

/** A Windows-like arrow that follows the mouse and dips when it clicks. */
const CURSOR_SCRIPT = `
(() => {
  const install = () => {
    if (document.getElementById("l8-video-cursor")) return;
    const cursor = document.createElement("div");
    cursor.id = "l8-video-cursor";
    cursor.innerHTML = '<svg width="26" height="34" viewBox="0 0 26 34"><path d="M2 2 L2 27 L8.5 21 L13 31.5 L17.5 29.5 L13 19.5 L22 19.5 Z" fill="#fff" stroke="#111" stroke-width="2" stroke-linejoin="round"/></svg>';
    Object.assign(cursor.style, {
      position: "fixed", left: "0px", top: "0px", zIndex: "2147483647", pointerEvents: "none",
      transformOrigin: "2px 2px", transition: "transform 90ms ease-out", opacity: "0",
      filter: "drop-shadow(0 2px 3px rgba(0,0,0,.35))",
    });
    document.documentElement.appendChild(cursor);
    addEventListener("mousemove", (event) => {
      cursor.style.opacity = window.__l8HideCursor ? "0" : "1";
      cursor.style.left = event.clientX - 2 + "px";
      cursor.style.top = event.clientY - 2 + "px";
    }, true);
    addEventListener("mousedown", () => { cursor.style.transform = "scale(0.82)"; }, true);
    window.__l8MoveCursor = (x, y) => {
      cursor.style.opacity = "1";
      cursor.style.left = x - 2 + "px";
      cursor.style.top = y - 2 + "px";
    };
    window.__l8PressCursor = () => {
      cursor.style.transform = "scale(0.82)";
      setTimeout(() => { cursor.style.transform = "scale(1)"; }, 140);
    };
    addEventListener("mouseup", () => { cursor.style.transform = "scale(1)"; }, true);
  };
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", install); else install();
})();
`;

/**
 * Lets `ms` of the app's time go by: the page's clock moves by as much of it
 * as real time allows, slowed down `SLOW_MOTION` times (see there).
 */
export async function pause(page, ms) {
  let left = ms;
  while (left > 0) {
    const started = performance.now();
    await page.waitForTimeout(TIME_STEP * SLOW_MOTION);
    const step = Math.min(left, Math.max(1, Math.round((performance.now() - started) / SLOW_MOTION)));
    await page.clock.runFor(step);
    left -= step;
  }
}

/**
 * Moves the mouse along a smooth, eased path, like a hand would. `drawnOnly`:
 * only the drawn cursor moves, the page gets no mouse event (the notch reacts
 * to the pointer as the real window would not in a browser).
 */
export async function glide(page, from, to, durationMs, drawnOnly = false) {
  const steps = Math.max(2, Math.round(durationMs / TIME_STEP));
  for (let step = 1; step <= steps; step += 1) {
    const t = step / steps;
    const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const x = from.x + (to.x - from.x) * eased;
    const y = from.y + (to.y - from.y) * eased;
    if (drawnOnly) await page.evaluate(([left, top]) => window.__l8MoveCursor(left, top), [x, y]);
    else await page.mouse.move(x, y);
    await pause(page, TIME_STEP);
  }
}

/** Types like a person, in the app's time. */
export async function typeText(page, text, delayMs) {
  for (const character of text) {
    await page.keyboard.type(character);
    await pause(page, delayMs);
  }
}

/** Slows the page down: its clock stops but for `pause`, its CSS animations run slower. */
async function slowDown(page, session) {
  const now = await page.evaluate(() => Date.now());
  // Well ahead: the clock keeps running until the call lands.
  await page.clock.pauseAt(now + 1000);
  await session.send("Animation.enable");
  await session.send("Animation.setPlaybackRate", { playbackRate: 1 / SLOW_MOTION });
}

/**
 * Records one clip. `act(page, mark)` plays the scene; `mark(name)` notes the
 * time of a moment (in seconds from the clip's start), for the edit.
 */
export async function recordClip({ name, url, width = 1280, height = 720, scale = 1.5 }, act) {
  const frames = [];
  const marks = {};
  const browser = await launchBrowser(scale);
  const context = await browser.newContext({ viewport: { width, height }, locale: "en-US" });
  await context.addInitScript(CURSOR_SCRIPT);
  const page = await context.newPage();
  await page.clock.install();
  const session = await context.newCDPSession(page);
  session.on("Page.screencastFrame", async ({ data, metadata, sessionId }) => {
    frames.push({ data, time: metadata.timestamp });
    await session.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await page.goto(`${PREVIEW_ORIGIN}/${url}`);
  await page.waitForLoadState("networkidle");
  await slowDown(page, session);
  await session.send("Page.startScreencast", {
    format: "jpeg",
    quality: 94,
    maxWidth: Math.round(width * scale),
    maxHeight: Math.round(height * scale),
    everyNthFrame: 1,
  });
  const startedAt = Date.now() / 1000;
  /** In seconds of the app's time from the start of the clip. */
  const mark = (label) => {
    marks[label] = Number(((Date.now() / 1000 - startedAt) / SLOW_MOTION).toFixed(3));
  };
  await act(page, mark);
  await session.send("Page.stopScreencast");
  await browser.close();
  writeClip(name, frames, startedAt, marks);
}

function writeClip(name, frames, startedAt, marks) {
  const folder = join(FRAMES_ROOT, name);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  mkdirSync(CLIPS_ROOT, { recursive: true });
  if (frames.length === 0) throw new Error(`No frame was painted for ${name}`);
  // Frames before the first act keep the first painted image. Nothing is
  // painted while the page stands still: the last image lasts until the end mark.
  const lastUntil = (time) => Math.max(time, startedAt + (marks.end ?? 0) * SLOW_MOTION) + TAIL_SECONDS * SLOW_MOTION;
  const lines = ["ffconcat version 1.0"];
  frames.forEach((frame, index) => {
    const file = `f${String(index).padStart(5, "0")}.jpg`;
    writeFileSync(join(folder, file), Buffer.from(frame.data, "base64"));
    const next = frames[index + 1]?.time ?? lastUntil(frame.time);
    const from = index === 0 ? Math.min(frame.time, startedAt) : frame.time;
    lines.push(`file '${file}'`, `duration ${Math.max(0.001, (next - from) / SLOW_MOTION).toFixed(4)}`);
  });
  writeFileSync(join(folder, "frames.ffconcat"), lines.join("\n"));
  const output = join(CLIPS_ROOT, `${name}.mp4`);
  const encoded = spawnSync(
    FFMPEG,
    ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", join(folder, "frames.ffconcat"),
      // This ffmpeg build has almost no filters: the output options do the conversion.
      "-r", String(OUTPUT_FPS), "-fps_mode", "cfr", "-pix_fmt", "yuv420p",
      "-c:v", "libx264", "-crf", "14", "-preset", "slow", output],
    { encoding: "utf8" },
  );
  if (encoded.status !== 0) throw new Error(`ffmpeg failed for ${name}: ${encoded.stderr}`);
  writeFileSync(join(CLIPS_ROOT, `${name}.json`), JSON.stringify({ marks, frames: frames.length }, null, 2));
  const seconds = (lastUntil(frames.at(-1).time) - startedAt) / SLOW_MOTION;
  console.log(`${name}: ${frames.length} frames over ${seconds.toFixed(1)} s (${(frames.length / seconds).toFixed(0)} fps), marks ${JSON.stringify(marks)}`);
}

/**
 * Edge, headless. The screencast sends CSS pixels whatever the page's own
 * density: only a density forced on the whole browser gives sharp frames.
 */
export async function launchBrowser(scale = 1) {
  return chromium.launch({
    channel: "msedge",
    headless: true,
    args: [
      "--hide-scrollbars",
      `--force-device-scale-factor=${scale}`,
      ...(process.env.L8_BROWSER_ARGS ?? "").split(" ").filter(Boolean),
    ],
  });
}
