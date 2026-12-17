import { newWidget } from "../widgets/desktop/layout/groups";
import { WIDGET_KINDS } from "../widgets/desktop/layout/widget-kinds";
import { previewIconTarget } from "./preview-icons";
import type {
  DesktopDisplayMode,
  DesktopItem,
  DesktopSnapshot,
  DesktopStage,
  DesktopWidget,
  DriveUsage,
  Forecast,
  PowerStatus,
  Sky,
  Vitals,
  WeatherPlace,
  WeatherSettings,
  WidgetKind,
} from "./types";

/**
 * The desktop widgets in the browser preview: `?window=desktop`.
 * `?layout=sizes` shows every widget in every size, `?layout=weather` (or any
 * other kind) every design of that kind in every size (`&bare`: without their
 * cards), `?layout=new` a screen that never had widgets. `&sky=snow`,
 * `&night` and `&city=none` change the weather, `&plugged` the battery. From
 * the console: `l8Preview.desktop.toggle()` (the shortcut), `l8Preview.desktop.setEditing(true)`.
 */

/** A soft wallpaper, for the glass materials. */
const GLOWS = [
  { color: "#6f86c9", x: 920, y: 130, rx: 1070, ry: 520 },
  { color: "#9fb3e8", x: 280, y: 216, rx: 920, ry: 475 },
  { color: "#f0a88e", x: 1260, y: 648, rx: 845, ry: 518 },
  { color: "#d9b8d6", x: 460, y: 734, rx: 768, ry: 432 },
];
export const PREVIEW_WALLPAPER = `data:image/svg+xml;utf8,${encodeURIComponent(
  [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1536" height="864">',
    '<rect width="1536" height="864" fill="#cfc8d8"/>',
    ...GLOWS.flatMap(({ color, x, y, rx, ry }, index) => [
      `<radialGradient id="glow${index}"><stop stop-color="${color}"/>`,
      `<stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`,
      `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="url(#glow${index})"/>`,
    ]),
    "</svg>",
  ].join(""),
)}`;

const app = (name: string) => ({ name, target: `C:\\Apps\\${name}.lnk`, icon: previewIconTarget(name) ?? undefined });

const WORK = ["Google Chrome", "Outlook", "Visual Studio Code", "Windows Terminal", "Figma", "Calculator", "Microsoft Edge"].map(app);
const GAMES = ["Steam", "Discord", "Blender"].map(app);
const EVERYTHING = [...WORK, ...GAMES, app("WhatsApp"), app("File Explorer"), app("Notes"), app("Photos")];

function widget(patch: Partial<DesktopWidget> & Pick<DesktopWidget, "id" | "kind">): DesktopWidget {
  const { id, kind, size = "medium" } = patch;
  return { ...newWidget(kind, size), ...patch, id };
}

const LAYOUTS: Record<string, DesktopWidget[] | null> = {
  desk: [
    widget({ id: "clock", kind: "clock" }),
    widget({ id: "calendar", kind: "calendar", size: "large", row: 2 }),
    widget({ id: "music", kind: "music", row: 6 }),
    widget({ id: "work", kind: "group", size: "wide", column: 14, name: "Travail", items: WORK }),
    widget({ id: "games", kind: "group", size: "medium", column: 14, row: 2, name: "Jeux", items: GAMES }),
    widget({ id: "all", kind: "group", size: "medium", column: 16, row: 2, name: "Tout", items: EVERYTHING }),
    widget({ id: "tile", kind: "group", size: "small", column: 16, row: 4, name: "Chat", items: EVERYTHING.slice(7) }),
    widget({ id: "lone", kind: "group", size: "small", column: 17, row: 4, name: "Figma", items: [app("Figma")] }),
  ],
  sizes: [
    widget({ id: "hands", kind: "clock", size: "small", design: "dial" }),
    widget({ id: "clock-s", kind: "clock", size: "small", column: 2 }),
    widget({ id: "clock-m", kind: "clock", row: 2 }),
    widget({ id: "bare", kind: "clock", row: 4, bare: true }),
    widget({ id: "cal-s", kind: "calendar", size: "small", column: 5 }),
    widget({ id: "cal-m", kind: "calendar", column: 5, row: 2 }),
    widget({ id: "cal-l", kind: "calendar", size: "large", column: 5, row: 4 }),
    widget({ id: "mus-s", kind: "music", size: "small", column: 10 }),
    widget({ id: "mus-m", kind: "music", column: 10, row: 2 }),
    widget({ id: "mus-l", kind: "music", size: "large", column: 10, row: 4 }),
    widget({ id: "grp-s", kind: "group", size: "small", column: 14, name: "Jeux", items: GAMES }),
    widget({ id: "grp-m", kind: "group", column: 16, name: "Travail", items: WORK }),
    widget({ id: "grp-w", kind: "group", size: "wide", column: 14, row: 2, name: "Travail", items: WORK }),
    widget({ id: "grp-l", kind: "group", size: "large", column: 14, row: 4, name: "Tout", items: EVERYTHING }),
  ],
  /** A tidy desk for the presentation video and the README (a 1280 × 720 page). */
  showcase: [
    widget({ id: "clock", kind: "clock", design: "digits" }),
    widget({ id: "weather", kind: "weather", design: "sky", row: 2 }),
    widget({ id: "music", kind: "music", design: "photo", row: 4 }),
    widget({ id: "system", kind: "system", design: "rings", column: 11 }),
    widget({ id: "calendar", kind: "calendar", design: "week", column: 11, row: 2 }),
    widget({ id: "battery", kind: "battery", design: "ring", size: "small", column: 11, row: 4 }),
    widget({ id: "storage", kind: "storage", design: "ring", size: "small", column: 13, row: 4 }),
  ],
  new: null,
};

/** Every design of a kind, in every size: the page finds each one a spot. */
function gallery(kind: string, bare: boolean): DesktopWidget[] | null {
  if (!(kind in WIDGET_KINDS)) return null;
  const { designs } = WIDGET_KINDS[kind as WidgetKind];
  return designs.flatMap((design) =>
    design.sizes.map(({ size }) =>
      widget({
        id: `${design.id}-${size}`,
        kind: kind as WidgetKind,
        size,
        design: design.id,
        bare: bare ? design.bare !== undefined : design.bare === "initial",
        name: kind === "group" ? "Gaming" : "",
        items: kind === "group" ? [...GAMES, ...EVERYTHING.slice(0, 7)] : [],
      }),
    ),
  );
}

const LYON: WeatherPlace = {
  name: "Lyon",
  region: "Auvergne-Rhône-Alpes, France",
  latitude: 45.75,
  longitude: 4.85,
};
const PLACES: WeatherPlace[] = [
  LYON,
  { name: "Lyon", region: "Mississippi, États-Unis", latitude: 34.22, longitude: -90.54 },
  { name: "Libreville", region: "Estuaire, Gabon", latitude: 0.39, longitude: 9.45 },
  { name: "Lille", region: "Hauts-de-France, France", latitude: 50.63, longitude: 3.06 },
];
export const PREVIEW_WEATHER: WeatherSettings = {
  place: new URLSearchParams(location.search).get("city") === "none" ? null : LYON,
  unit: "celsius",
};

const PLUGGED = new URLSearchParams(location.search).has("plugged");

const GIGABYTE = 1024 ** 3;
const DRIVES: DriveUsage[] = [
  { letter: "C:", label: "Windows", free: 124 * GIGABYTE, total: 476 * GIGABYTE, system: true },
  { letter: "D:", label: "Jeux", free: 61 * GIGABYTE, total: 931 * GIGABYTE, system: false },
  { letter: "E:", label: "Photos", free: 1270 * GIGABYTE, total: 1863 * GIGABYTE, system: false },
];
const POWER: PowerStatus = {
  battery: PLUGGED
    ? { percent: 100, charging: false, secondsLeft: null }
    : { percent: 64, charging: false, secondsLeft: 8100 },
  onMains: PLUGGED,
  saverOn: false,
  mode: "balanced",
};

const HOUR_MS = 3_600_000;
const DAY_SKIES: Sky[] = ["partlyCloudy", "rain", "drizzle", "cloudy", "clear", "clear", "snow"];
const HIGHS = [14, 12, 11, 13, 16, 17, 9];
const LOWS = [7, 8, 5, 4, 6, 9, 1];

function previewForecast({ place, unit }: WeatherSettings): Forecast | null {
  if (!place) return null;
  const parameters = new URLSearchParams(location.search);
  const sky = (parameters.get("sky") as Sky | null) ?? "partlyCloudy";
  const daylight = !parameters.has("night");
  const degrees = (celsius: number) => (unit === "celsius" ? celsius : celsius * 1.8 + 32);
  const thisHour = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
  const midnight = new Date().setHours(0, 0, 0, 0);
  return {
    place: place.name,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    unit,
    updatedAtMs: Date.now(),
    now: { temperature: degrees(12.4), feelsLike: degrees(10.1), sky, daylight, humidity: 73, wind: 17 },
    hours: Array.from({ length: 12 }, (_, index) => ({
      atMs: thisHour + index * HOUR_MS,
      temperature: degrees(12 + 3 * Math.sin(index / 2)),
      sky: index < 2 ? sky : (DAY_SKIES[index % 4] ?? sky),
      daylight: index < 4 ? daylight : !daylight,
    })),
    days: DAY_SKIES.map((daySky, index) => ({
      atMs: midnight + index * 24 * HOUR_MS,
      high: degrees(HIGHS[index] ?? 0),
      low: degrees(LOWS[index] ?? 0),
      sky: index === 0 ? sky : daySky,
      rainChance: daySky === "rain" ? 80 : 10,
    })),
  };
}

/** A PC that works a little, differently at each reading. */
function previewVitals(): Vitals {
  const at = performance.now() / 1000;
  const wave = (period: number, phase = 0) => Math.sin((at / period) * Math.PI * 2 + phase);
  return {
    cpu: 34 + 16 * wave(23) + 9 * wave(5, 1) + Math.random() * 6,
    memory: { used: (19.4 + 0.8 * wave(40)) * GIGABYTE, total: 31.7 * GIGABYTE },
    gpu: 22 + 14 * wave(17, 2) + Math.random() * 4,
    network: { down: Math.max(0, 2.4 + 2 * wave(13)) * 1024 ** 2, up: Math.max(0, 180 + 120 * wave(9)) * 1024 },
    uptimeMinutes: 312,
  };
}

const DESKTOP_ITEMS: DesktopItem[] = [
  ...["Steam", "Discord", "Blender", "WhatsApp", "Google Chrome"].map((name) => ({
    name,
    path: `C:\\Users\\you\\Desktop\\${name}.lnk`,
    kind: "app" as const,
  })),
  { name: "Projects", path: "C:\\Users\\you\\Desktop\\Projects", kind: "folder" },
  { name: "Notes.txt", path: "C:\\Users\\you\\Desktop\\Notes.txt", kind: "file" },
];

/** Same rules as desktop/stage.rs. */
export function createPreviewDesktop(emit: (event: string, payload: unknown) => void, mode: () => DesktopDisplayMode) {
  const parameters = new URLSearchParams(location.search);
  // Behind the transparent page, exactly what its glass refracts.
  if (parameters.get("window") === "desktop") {
    document.body.style.background = `url("${PREVIEW_WALLPAPER}") center / cover`;
  }
  const requested = parameters.get("layout") ?? "desk";
  let widgets: DesktopWidget[] | null = LAYOUTS[requested] ?? gallery(requested, parameters.has("bare"));
  const resting = (): DesktopStage => ({ shown: mode() === "fixed", front: false, editing: false });
  let stage = resting();
  const move = (next: DesktopStage) => {
    stage = next;
    emit("desktop:stage", stage);
  };
  return {
    snapshot: (): DesktopSnapshot => ({ widgets, stage, bottomInset: 58, primary: true }),
    ready: () => move(stage),
    save: (next: DesktopWidget[]) => {
      widgets = next;
    },
    saved: () => widgets,
    toggle: () => {
      if (stage.editing) return move(resting());
      const shown = !stage.shown;
      move({ shown, front: shown && mode() === "onDemand", editing: false });
    },
    setEditing: (editing: boolean) =>
      move({ shown: true, front: editing || mode() === "onDemand", editing }),
    sendBack: () => {
      if (stage.front) move(resting());
    },
    items: () => DESKTOP_ITEMS,
    vitals: previewVitals,
    drives: () => DRIVES,
    power: () => POWER,
    forecast: previewForecast,
    searchPlaces: (query: string) =>
      PLACES.filter(({ name }) => name.toLowerCase().startsWith(query.trim().toLowerCase())),
  };
}
