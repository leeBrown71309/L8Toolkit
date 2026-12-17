import { PREVIEW_WALLPAPER } from "./preview-desktop";
import { previewIconTarget } from "./preview-icons";
import type {
  AppearanceSettings,
  DockSettings,
  PopoverContent,
  RecentApp,
  SearchResult,
  StartImageFile,
  ThemeMode,
} from "./types";

/**
 * The Start panel in the browser preview: `?window=dock-popover&start`.
 * `&layout=floating` shows the other layout, `&center=image` the picture in
 * the middle (`&image=none`: not chosen yet; `&image=test.gif`: that file of
 * `preview-icons.local/`), `&scale=150` its size. `&material=acrylic`,
 * `&theme=light`, `&surface=4a1424` and `&phone` change the rest.
 * Console: `l8Preview.start.close()` and `l8Preview.start.open()` play its motions again.
 */

const DOCK_HEIGHT = 70;
/** Each opening is a new popover, as when Rust shows it again. */
let startGeneration = 0;
/** The popover closes its card this long before Rust would empty it. */
const START_CLOSE_MS = 420;

/** A cut-out figure, transparent all around, standing in for the user's picture. */
const PREVIEW_START_IMAGE = `data:image/svg+xml;utf8,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="620" height="760" viewBox="0 0 620 760">
  <defs>
    <linearGradient id="suit" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="#ffffff"/><stop offset="1" stop-color="#b9c0d6"/>
    </linearGradient>
    <linearGradient id="visor" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="#2b3566"/><stop offset=".55" stop-color="#7d6bd0"/><stop offset="1" stop-color="#f0a88e"/>
    </linearGradient>
  </defs>
  <path d="M120 760c-10-190 40-320 190-320s200 130 190 320z" fill="url(#suit)"/>
  <path d="M150 560c-60 30-90 110-92 200h80zM470 560c60 30 90 110 92 200h-80z" fill="#d4d9e8"/>
  <rect x="225" y="560" width="170" height="110" rx="26" fill="#eef0f7"/>
  <circle cx="265" cy="615" r="15" fill="#ec6f8e"/><circle cx="310" cy="615" r="15" fill="#4c9af0"/>
  <rect x="338" y="600" width="36" height="30" rx="8" fill="#b9c0d6"/>
  <ellipse cx="310" cy="250" rx="205" ry="210" fill="url(#suit)"/>
  <ellipse cx="310" cy="262" rx="158" ry="148" fill="url(#visor)"/>
  <path d="M200 205c20-42 60-66 104-70" stroke="#fff" stroke-opacity=".75" stroke-width="16" stroke-linecap="round" fill="none"/>
  <rect x="84" y="205" width="36" height="100" rx="18" fill="#9aa3c0"/>
  <rect x="500" y="205" width="36" height="100" rx="18" fill="#9aa3c0"/>
</svg>`)}`;

const RECENT_NAMES = ["Visual Studio Code", "Google Chrome", "Figma", "WhatsApp", "Windows Terminal", "Outlook", "Steam"];

const RECENT: RecentApp[] = RECENT_NAMES.map((name, index) => ({
  id: name,
  name,
  executable: previewIconTarget(name),
  running: index < 4,
}));

const parameters = () => new URLSearchParams(location.search);

/** The sample figure, or a file of `preview-icons.local/` asked for by name. */
export async function previewStartImage(): Promise<StartImageFile> {
  const name = parameters().get("image");
  if (!name) return { source: PREVIEW_START_IMAGE, animated: false };
  const file = await fetch(`/preview-icons.local/${name}`).then((response) => response.blob());
  const source = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  return { source, animated: file.type === "image/gif" };
}

type StartSettings = Pick<DockSettings, "startLayout" | "startCenter" | "startImage" | "startImageScale">;

export function previewStartSettings(): StartSettings {
  return {
    startLayout: parameters().get("layout") === "floating" ? "floating" : "dashboard",
    startCenter: parameters().get("center") === "image" ? "image" : "widgets",
    startImage: parameters().get("image") === "none" ? null : "C:\\Users\\you\\Pictures\\astronaut.png",
    startImageScale: Number(parameters().get("scale") ?? 100),
  };
}

/** The theme and material asked for in the address, over the preview's own. */
export function previewStartAppearance(appearance: AppearanceSettings): AppearanceSettings {
  const asked = parameters();
  if (!asked.has("start")) return appearance;
  const surface = asked.get("surface");
  return {
    ...appearance,
    surfaceColor: surface ? `#${surface}` : appearance.surfaceColor,
    theme: (asked.get("theme") as ThemeMode | null) ?? appearance.theme,
    material: (asked.get("material") as AppearanceSettings["material"] | null) ?? appearance.material,
  };
}

/** Opens the panel at once, as a press on the Start button would. */
export function openPreviewStart(emit: (event: string, payload: unknown) => void, apps: SearchResult[]): void {
  const asked = parameters();
  if (!asked.has("start")) return;
  document.body.style.background = `url("${PREVIEW_WALLPAPER}") center / cover`;
  const frosted = ["mica", "acrylic"].includes(asked.get("material") ?? "");
  const content: PopoverContent = {
    kind: "launcher",
    overview: {
      userName: "lee brown",
      frequent: apps.slice(0, 12),
      recent: RECENT,
      system: { battery: { percent: 64, charging: false }, memoryPercent: 61, uptimeMinutes: 312 },
      desktops: { count: 3, current: 0, currentName: null },
    },
    showPhone: asked.has("phone"),
    dockHeight: DOCK_HEIGHT,
    backdrop: { dim: true, stage: PREVIEW_WALLPAPER, frost: frosted ? PREVIEW_WALLPAPER : null },
  };
  startGeneration += 1;
  const generation = startGeneration;
  emit("dock-popover:content", [generation, content]);
  window.setTimeout(() => emit("dock-popover:shown", generation), 60);
}

/** Puts the Start panel away, as a second press of the Windows key would. */
export function closePreviewStart(emit: (event: string, payload: unknown) => void): void {
  const generation = startGeneration;
  emit("dock-popover:closing", generation);
  window.setTimeout(() => emit("dock-popover:content", [generation, null]), START_CLOSE_MS);
}
