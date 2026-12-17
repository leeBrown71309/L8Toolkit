// The clips of the presentation video, filmed from the app's browser preview.
// `node capture/record-clips.mjs [name...]` records them all, or those named.
// Needs the preview running: `bun run dev` at the repository root.

import { glide, pause, recordClip, typeText } from "./recorder.mjs";

/** Where the drawn cursor is, so that each move starts from it; `drawnOnly`: see `glide`. */
const pointer = { x: 0, y: 0, drawnOnly: false };

async function moveTo(page, x, y, durationMs = 450) {
  await glide(page, pointer, { x, y }, durationMs, pointer.drawnOnly);
  pointer.x = x;
  pointer.y = y;
}

async function placeCursor(page, x, y, drawnOnly = false) {
  Object.assign(pointer, { x, y, drawnOnly });
  if (drawnOnly) await page.evaluate(([left, top]) => window.__l8MoveCursor(left, top), [x, y]);
  else await page.mouse.move(x, y);
}

/**
 * Glides to the middle of an element and clicks it. The click goes to the
 * element itself: in the real app Windows decides which part of the notch
 * takes clicks, and a page in a browser would see them land beside it.
 */
async function clickOn(page, locator, durationMs = 450) {
  const target = locator.first();
  const box = await target.boundingBox();
  if (!box) throw new Error(`Nothing to click: ${locator}`);
  await moveTo(page, box.x + box.width / 2, box.y + box.height / 2, durationMs);
  await pause(page, 90);
  await page.evaluate(() => window.__l8PressCursor?.());
  await target.evaluate((element) => element.click());
}

/** A visible button by its exact text (accessible names may say more than the text). */
const button = (page, text) =>
  // Spaces may be non-breaking ("25 min").
  page.locator("button:visible", { hasText: new RegExp(`^\\s*${text.replaceAll(" ", "\\s+")}\\s*$`) });

/** The notch fills more of the picture on a smaller page, drawn at twice the density. */
const NOTCH_FRAME = { width: 960, height: 540, scale: 2 };
/** Closer still, for the notch's small bars (accents, brightness). */
const NOTCH_CLOSE_FRAME = { width: 640, height: 360, scale: 3 };

/** Lets the page run until `ready` (evaluated in it) holds, for at most `limitMs` of its time. */
async function waitFor(page, ready, limitMs = 12000) {
  for (let waited = 0; waited < limitMs; waited += 200) {
    if (await page.evaluate(ready)) return;
    await pause(page, 200);
  }
  throw new Error(`Still waiting after ${limitMs} ms: ${ready}`);
}

const imagesLoaded = () => [...document.images].every((image) => image.complete && image.naturalWidth > 0);

/**
 * Every design of a kind of widget: they leave, then come back the way
 * `transition` says (notch, edges, cascade or fade), and stay `holdMs`.
 */
function widgetGallery(layout, transition, holdMs = 2600) {
  return {
    url: `?window=desktop&layout=${layout}&transition=${transition}`,
    act: async (page, mark) => {
      await pause(page, 1500);
      await waitFor(page, imagesLoaded);
      await page.evaluate(() => window.l8Preview.desktop.toggle());
      await pause(page, 1400);
      mark("in");
      await page.evaluate(() => window.l8Preview.desktop.toggle());
      await pause(page, holdMs);
      mark("end");
    },
  };
}

/** The Settings window's own buttons, in the order of its side bar. */
const navEntry = (page, index) => page.locator(".settings-nav button").nth(index);

const emit = (page, event, payload) =>
  page.evaluate(([name, data]) => window.l8Preview.emit(name, data), [event, payload]);

const CLIPS = {
  /** The notch opens with its shortcut; a search fills in as it is typed, then a sum. */
  "notch-search": {
    url: "?window=notch",
    ...NOTCH_FRAME,
    act: async (page, mark) => {
      await pause(page, 600);
      mark("open");
      await emit(page, "notch:opened", { source: "hotkey" });
      await pause(page, 900);
      mark("type");
      await typeText(page, "fig", 160);
      await pause(page, 1100);
      mark("sum");
      for (let index = 0; index < 3; index += 1) await page.keyboard.press("Backspace");
      await typeText(page, "12*4", 140);
      await pause(page, 1200);
      mark("end");
    },
  },

  /** From one mode of the notch to the next: the notch reshapes itself each time. */
  "notch-modes": {
    url: "?window=notch&timerSpeed=40",
    ...NOTCH_FRAME,
    act: async (page, mark) => {
      await placeCursor(page, 860, 420, true);
      // The page listens a moment after it loads.
      await pause(page, 700);
      await emit(page, "notch:opened", { source: "hotkey" });
      await pause(page, 900);
      mark("music");
      await clickOn(page, button(page, "Music"));
      await pause(page, 1900);
      mark("timer");
      await clickOn(page, button(page, "Timer"));
      await pause(page, 700);
      await clickOn(page, button(page, "25 min"), 350);
      await pause(page, 400);
      await clickOn(page, button(page, "Start"), 350);
      await pause(page, 1600);
      mark("recents");
      await clickOn(page, button(page, "Recents"));
      await pause(page, 700);
      // The carousel slides with the arrow keys, its panel having the focus.
      await page.evaluate(() => document.querySelector(".recents")?.focus());
      await moveTo(page, 700, 330, 300);
      mark("slide");
      for (const key of ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowLeft"]) {
        await page.keyboard.press(key);
        await pause(page, 520);
      }
      await pause(page, 300);
      mark("displays");
      await clickOn(page, button(page, "Displays"));
      await pause(page, 900);
      await moveTo(page, 760, 200, 500);
      await pause(page, 1200);
      mark("end");
    },
  },

  /** Quick Accent: holding a letter offers its accents in the notch. */
  accent: {
    url: "?window=notch",
    ...NOTCH_CLOSE_FRAME,
    act: async (page, mark) => {
      await pause(page, 500);
      mark("show");
      const characters = ["é", "è", "ê", "ë", "ē"];
      for (let index = 0; index < 4; index += 1) {
        await emit(page, "accent:state", { visible: true, characters, index });
        await pause(page, index === 0 ? 700 : 380);
      }
      await emit(page, "accent:state", { visible: false, characters, index: 3 });
      await pause(page, 900);
      mark("end");
    },
  },

  /** The brightness keys show their bar in the notch. */
  brightness: {
    url: "?window=notch",
    ...NOTCH_CLOSE_FRAME,
    act: async (page, mark) => {
      await pause(page, 500);
      mark("show");
      for (const level of [40, 50, 60, 70, 80]) {
        await page.evaluate((value) => window.l8PreviewEmit("notch:brightness", { level: value }), level);
        await pause(page, 260);
      }
      await pause(page, 1900);
      mark("end");
    },
  },

  /** The dock: a hand sweeps over it (magnification), then the wheel turns the volume. */
  dock: {
    url: "?window=dock",
    // A narrow page: the dock fills the picture.
    width: 720,
    height: 405,
    scale: 1920 / 720,
    act: async (page, mark) => {
      await placeCursor(page, 690, 180);
      await pause(page, 400);
      mark("sweep");
      await moveTo(page, 640, 383, 450);
      await moveTo(page, 70, 383, 1500);
      await moveTo(page, 432, 383, 1000);
      mark("click");
      await page.mouse.down();
      await pause(page, 80);
      await page.mouse.up();
      await pause(page, 900);
      mark("volume");
      for (let step = 0; step < 6; step += 1) {
        await page.mouse.wheel(0, -100);
        await pause(page, 140);
      }
      await pause(page, 1400);
      mark("end");
    },
  },

  /** The dock at rest, without a cursor: the stage of the genie scene. */
  "dock-rest": {
    url: "?window=dock",
    width: 720,
    height: 405,
    scale: 1920 / 720,
    act: async (page, mark) => {
      // The icons load one by one after the page: wait until every one is drawn.
      for (let attempt = 0; attempt < 60; attempt += 1) {
        await pause(page, 200);
        const ready = await page.evaluate(() => {
          const images = [...document.querySelectorAll("img")];
          return images.length >= 9 && images.every((image) => image.complete && image.naturalWidth > 0);
        });
        if (ready) break;
      }
      await pause(page, 600);
      mark("end");
    },
  },

  /** Adding a widget: the edit mode, the gallery rising from its bar, a pick, and it lands on the desktop. */
  "widget-add": {
    url: "?window=desktop&layout=showcase",
    act: async (page, mark) => {
      await pause(page, 1500);
      await waitFor(page, imagesLoaded);
      await placeCursor(page, 760, 420);
      await pause(page, 1500);
      mark("edit");
      await page.evaluate(() => window.l8Preview.desktop.setEditing(true));
      await pause(page, 900);
      mark("add");
      await clickOn(page, page.locator(".desk-editbar__button").first(), 550);
      await pause(page, 1100);
      mark("browse");
      for (let step = 0; step < 3; step += 1) {
        await page.keyboard.press("ArrowRight");
        await pause(page, 520);
      }
      mark("lyrics");
      await clickOn(page, page.locator(".desk-gallery__kind", { hasText: /^Lyrics$/ }), 450);
      await pause(page, 1000);
      mark("pick");
      await clickOn(page, page.locator(".gallery-card[aria-selected='true']"), 450);
      await pause(page, 1600);
      mark("done");
      await clickOn(page, page.locator(".desk-editbar__button--primary"), 500);
      await pause(page, 1400);
      mark("end");
    },
  },

  /** The Start panel with your own picture: it opens, then All apps slides the picture away. */
  start: {
    url: "?window=dock-popover&start&center=image",
    act: async (page, mark) => {
      await placeCursor(page, 1100, 650);
      await page.evaluate(() => window.l8Preview.start.close());
      await pause(page, 900);
      mark("open");
      await page.evaluate(() => window.l8Preview.start.open());
      await pause(page, 1700);
      mark("hover");
      await moveTo(page, 820, 420, 700);
      await moveTo(page, 560, 500, 700);
      mark("all");
      await clickOn(page, button(page, "All apps"), 600);
      await pause(page, 1700);
      mark("home");
      await clickOn(page, button(page, "Home"), 450);
      await pause(page, 1500);
      mark("end");
    },
  },

  /** The same Start panel in other colors, for a quick montage. */
  "start-bordeaux": {
    url: "?window=dock-popover&start&center=image&surface=4a1424",
    act: async (page, mark) => {
      await pause(page, 1500);
      mark("end");
    },
  },
  "start-light": {
    url: "?window=dock-popover&start&theme=light",
    act: async (page, mark) => {
      await pause(page, 1500);
      mark("end");
    },
  },
  "start-widgets": {
    url: "?window=dock-popover&start",
    act: async (page, mark) => {
      await pause(page, 1500);
      mark("end");
    },
  },

  /** Desktop widgets come out of the notch, go away with the shortcut, and come back. */
  desktop: {
    url: "?window=desktop&layout=showcase",
    act: async (page, mark) => {
      await page.evaluate(() => window.l8Preview.desktop.toggle());
      await pause(page, 1200);
      mark("in");
      await page.evaluate(() => window.l8Preview.desktop.toggle());
      await pause(page, 2600);
      mark("away");
      await page.evaluate(() => window.l8Preview.desktop.toggle());
      await pause(page, 1400);
      mark("back");
      await page.evaluate(() => window.l8Preview.desktop.toggle());
      await pause(page, 2200);
      mark("end");
    },
  },

  /** Galleries of the widgets, each coming in its own way. */
  "widgets-clock": widgetGallery("clock", "cascade"),
  "widgets-music": widgetGallery("music", "edges"),
  "widgets-lyrics": widgetGallery("lyrics", "fade", 9000),
  "widgets-calendar": widgetGallery("calendar", "cascade"),
  "widgets-weather": widgetGallery("weather", "notch"),
  "widgets-system": widgetGallery("system", "edges"),

  /** The Settings window: palettes recolour it live, then the dock's and the widgets' animations. */
  settings: {
    url: "?window=settings",
    width: 1100,
    height: 700,
    scale: 1.6,
    act: async (page, mark) => {
      await waitFor(page, () => document.querySelectorAll(".settings-nav button").length > 15);
      // Notch › Appearance, before the part of the clip that is used.
      await navEntry(page, 8).evaluate((element) => element.click());
      await pause(page, 900);
      await placeCursor(page, 760, 600);
      await pause(page, 300);
      mark("palette");
      for (const name of ["Bordeaux", "Ocean", "Plum", "Forest"]) {
        await clickOn(page, page.locator(".palette-card", { hasText: name }), 380);
        await pause(page, 480);
      }
      mark("dock");
      await clickOn(page, navEntry(page, 15), 600);
      await pause(page, 800);
      await clickOn(page, button(page, "Strong"), 500);
      await pause(page, 700);
      mark("widgets");
      await clickOn(page, navEntry(page, 19), 600);
      await pause(page, 700);
      await clickOn(page, button(page, "Cascade"), 450);
      await pause(page, 900);
      mark("end");
    },
  },

  /** The status area: its panels open from the pill at the top right. */
  status: {
    url: "?window=status-area",
    scale: 2.25,
    act: async (page, mark) => {
      await placeCursor(page, 900, 260);
      await pause(page, 400);
      mark("sound");
      await clickOn(page, page.getByRole("button", { name: /^Sound/ }), 700);
      await pause(page, 1600);
      mark("network");
      await clickOn(page, page.getByRole("button", { name: /^Network/ }), 400);
      await pause(page, 1500);
      mark("battery");
      await clickOn(page, page.getByRole("button", { name: /^Battery/ }), 400);
      await pause(page, 1500);
      mark("end");
    },
  },
};

const wanted = process.argv.slice(2);
for (const [name, clip] of Object.entries(CLIPS)) {
  if (wanted.length === 0 || wanted.includes(name)) {
    await recordClip({ name, ...clip }, clip.act);
  }
}
