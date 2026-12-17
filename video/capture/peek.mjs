// Screenshots of preview pages, to plan a clip: `node capture/peek.mjs "<query>" ...`
// (each a query of http://localhost:1420, e.g. "?window=desktop&layout=showcase"). Saved in out/peek/.
// PEEK_WAIT (ms), PEEK_SIZE ("1280x720") and PEEK_SCALE (density) change the shot.

import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { launchBrowser, PREVIEW_ORIGIN } from "./recorder.mjs";

const folder = resolve(import.meta.dirname, "../out/peek");
mkdirSync(folder, { recursive: true });
const [width, height] = (process.env.PEEK_SIZE ?? "1280x720").split("x").map(Number);
const browser = await launchBrowser(Number(process.env.PEEK_SCALE ?? 1));
try {
  for (const [index, query] of process.argv.slice(2).entries()) {
    const context = await browser.newContext({ viewport: { width, height }, locale: "en-US" });
    const page = await context.newPage();
    await page.goto(`${PREVIEW_ORIGIN}/${query}`);
    await page.waitForTimeout(Number(process.env.PEEK_WAIT ?? 1800));
    // Through the browser itself: Playwright's own screenshot ignores the forced density.
    const session = await context.newCDPSession(page);
    const { data } = await session.send("Page.captureScreenshot", { format: "jpeg", quality: 92 });
    writeFileSync(join(folder, `${index}.jpg`), Buffer.from(data, "base64"));
    await context.close();
  }
} finally {
  await browser.close();
}
