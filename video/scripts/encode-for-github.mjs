// Encodes out/master.mp4 (Remotion's high-quality render) into out/l8-toolkit.mp4,
// small enough for a README: GitHub refuses videos over 10 MB on free plans.
// Two passes at the bit rate that lands the file just under TARGET_BYTES.
// `node scripts/encode-for-github.mjs`, after `bun run render:master`.

import { spawnSync } from "node:child_process";
import { existsSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

const OUT = "out";
const MASTER = join(OUT, "master.mp4");
const OUTPUT = join(OUT, "l8-toolkit.mp4");
const TOOLS = join("node_modules", "@remotion", "compositor-win32-x64-msvc");
const FFMPEG = join(TOOLS, "ffmpeg.exe");
const FFPROBE = join(TOOLS, "ffprobe.exe");
/** A margin under GitHub's 10 MB: two-pass lands within a few percent of its target. */
const TARGET_BYTES = 9.4 * 1000 * 1000;
const AUDIO_BITS_PER_SECOND = 144_000;
/** AAC at this rate overshoots the master's peaks a little: leave it the room. */
const AUDIO_GAIN = 0.86;

function run(tool, args) {
  const result = spawnSync(tool, args, { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`${tool} ${args.join(" ")} failed:\n${result.stderr}`);
  return result.stdout;
}

if (!existsSync(MASTER)) throw new Error(`No ${MASTER}: run \`bun run render:master\` first.`);
const seconds = Number(run(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", MASTER]));
const videoBitsPerSecond = Math.floor((TARGET_BYTES * 8) / seconds - AUDIO_BITS_PER_SECOND);
const passLog = join(OUT, "x264pass");
const common = ["-v", "error", "-y", "-i", MASTER, "-c:v", "libx264", "-preset", "slow", "-b:v", `${videoBitsPerSecond}`];
run(FFMPEG, [...common, "-pass", "1", "-passlogfile", passLog, "-an", "-f", "mp4", process.platform === "win32" ? "NUL" : "/dev/null"]);
run(FFMPEG, [
  ...common,
  "-pass", "2",
  "-passlogfile", passLog,
  "-pix_fmt", "yuv420p",
  "-movflags", "+faststart",
  "-af", `volume=${AUDIO_GAIN}`,
  "-c:a", "aac",
  "-b:a", `${AUDIO_BITS_PER_SECOND}`,
  OUTPUT,
]);
for (const leftover of [`${passLog}-0.log`, `${passLog}-0.log.mbtree`]) rmSync(leftover, { force: true });
const size = statSync(OUTPUT).size;
console.log(`${OUTPUT}: ${(size / 1e6).toFixed(2)} MB over ${seconds.toFixed(1)} s (${Math.round(videoBitsPerSecond / 1000)} kb/s video)`);
if (size > 10 * 1000 * 1000) throw new Error("Over 10 MB: lower TARGET_BYTES and encode again.");
