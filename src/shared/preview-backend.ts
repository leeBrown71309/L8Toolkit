import { createPreviewDesktop, PREVIEW_WALLPAPER, PREVIEW_WEATHER } from "./preview-desktop";
import { previewLyrics, previewTranslation } from "./preview-lyrics";
import { createPreviewDisplays } from "./preview-displays";
import { createPreviewDock } from "./preview-dock";
import { previewIcon, previewIconTarget } from "./preview-icons";
import { createPreviewRecents } from "./preview-recents";
import { createPreviewStatusArea } from "./preview-status-area";
import {
  closePreviewStart,
  openPreviewStart,
  previewStartAppearance,
  previewStartImage,
  previewStartSettings,
} from "./preview-start";
import { createPreviewTimer } from "./preview-timer";
import type { Backend, Unlisten } from "./backend";
import type {
  AppSettings,
  NowPlaying,
  ResultKind,
  SearchResult,
  SearchSection,
  SettingsSnapshot,
  UpdateState,
  AccentPreviewRow,
  DesktopTransition,
} from "./types";

/**
 * In-browser stand-in for the Rust backend, used only when the UI runs outside
 * Tauri (`bun run dev` in a browser) so the design can be iterated on quickly.
 * Trigger events from the console: `window.l8Preview.emit("notch:opened", { source: "hotkey" })`.
 * Accent bar: `window.l8Preview.emit("accent:state", { visible: true, characters: ["é", "è", "ê", "ë"], index: 1 })`.
 * Screenshot peek: `window.l8Preview.recents.screenshot()`.
 * Shelf drop: `window.l8Preview.emit("notch:file-drag", { type: "enter" })`, then
 * `window.l8Preview.recents.addFiles(["C:\\Docs\\Plan.pdf"])` and `emit("notch:file-drag", { type: "drop" })`.
 * Timer: `window.l8Preview.timer.apply({ type: "startCountdown", durationMs: 60000 })` (`?timerSpeed=40` runs it faster).
 * Desktop widgets: `&transition=edges`, `cascade` or `fade` changes how they come and go.
 */

const DESKTOP_TRANSITIONS: readonly DesktopTransition[] = ["notch", "edges", "cascade", "fade"];

/** The widgets' way in and out asked for in the address, or the default one. */
function previewDesktopTransition(): DesktopTransition {
  const requested = new URLSearchParams(location.search).get("transition");
  return DESKTOP_TRANSITIONS.find((transition) => transition === requested) ?? "notch";
}

/** The preview's pretend system volume, for the dock's wheel. */
let previewVolume = 0.42;

/** Well-known apps: their real icons show when `preview-icons.local/` exists (see preview-icons.ts). */
const PREVIEW_APPS = [
  "Visual Studio Code",
  "Google Chrome",
  "Figma",
  "Discord",
  "Windows Terminal",
  "Steam",
  "File Explorer",
  "Outlook",
  "WhatsApp",
  "Blender",
  "Calculator",
  "Microsoft Edge",
];

const PREVIEW_FILES = [
  { name: "Quarterly report.pdf", parent: "~\\Documents\\Finance", folder: false },
  { name: "l8_tools_kits", parent: "~\\Desktop\\My_workspace\\dev", folder: true },
  { name: "invoice-2026-11.pdf", parent: "~\\Downloads", folder: false },
  { name: "Photos 2026", parent: "~\\Pictures", folder: true },
];

/** A sunset of plain shapes: no real art. */
const PREVIEW_COVER =
  "data:image/svg+xml," +
  encodeURIComponent(
    [
      '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><defs>',
      '<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#16325c"/><stop offset=".42" stop-color="#d9703f"/>',
      '<stop offset=".7" stop-color="#ffc46b"/></linearGradient>',
      '<linearGradient id="near" x2="0" y2="1"><stop stop-color="#5b2f1e"/><stop offset="1" stop-color="#1c0f12"/></linearGradient>',
      '</defs><rect width="600" height="600" fill="url(#sky)"/><circle cx="410" cy="300" r="62" fill="#ffe9b8"/>',
      '<path d="M0 420 120 300l90 80 130-150 120 130 140-60v300H0z" fill="#a4512e"/>',
      '<path d="M0 500l160-110 110 70 150-80 180 90v130H0z" fill="url(#near)"/></svg>',
    ].join(""),
  );

function previewTrack(): NowPlaying {
  return {
    title: "Stargazing",
    artist: "Myles Smith",
    album: "Stargazing",
    sourceName: "Spotify",
    sourceLaunchTarget: "Spotify",
    artwork: PREVIEW_COVER,
    playing: true,
    positionMs: 84_000,
    durationMs: 238_000,
    updatedAtMs: Date.now(),
    canToggle: true,
    canNext: true,
    canPrevious: true,
    canSeek: true,
    shuffle: false,
    repeat: "off",
  };
}

const DEFAULT_SETTINGS: AppSettings = {
  schemaVersion: 7,
  language: "system",
  appTheme: "dark",
  launchAtStartup: false,
  pauseInFullscreen: true,
  adminHelper: false,
  autoUpdate: false,
  appearance: { theme: "dark", material: "solid", accent: "ember", customAccent: null, surfaceColor: null, compactFollowsTheme: false },
  notch: { idleDisplay: "visible", hoverToOpen: true, openFromTopEdge: true, brightnessBar: true },
  spotlight: {
    enabled: true,
    hotkey: "Alt+Space",
    webSearchEngine: "google",
    indexFiles: true,
    extraFolders: ["D:\\Projects"],
  },
  music: { enabled: true, showInNotch: true, peekOnTrackChange: true, artworkTint: true, showAudioBars: true },
  quickAccent: { enabled: true, languages: ["fr"], trigger: "spaceAndArrows" },
  timer: {
    enabled: true,
    showInNotch: true,
    notify: true,
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    roundsBeforeLongBreak: 4,
    autoContinue: true,
  },
  recents: { enabled: true, limit: 10, screenshotPeek: true, keepPasswordManagerItems: true },
  dock: {
    enabled: false,
    allScreens: false,
    mode: "reserved",
    appearance: previewStartAppearance({ theme: "dark", material: "solid", accent: "ember", customAccent: null, surfaceColor: null, compactFollowsTheme: false }),
    pinned: [{ path: "C:\\Apps\\Mail.exe", name: "Mail" }],
    stacks: [{ path: "C:\\Users\\you\\Downloads", name: "Downloads" }],
    iconSize: "medium",
    showBadges: true,
    groupSize: 5,
    showRunningIndicators: true,
    showDesktops: true,
    showSettingsButton: true,
    startMenu: "l8",
    ...previewStartSettings(),
    startWindowsKey: true,
    startShowPhone: false,
    runningIndicator: "dots",
    startBackdrop: true,
    startImageSlides: true,
    startWidgets: [],
    wheelVolume: true,
    keyVolume: true,
    volumePercent: true,
    animation: { magnification: "medium", wave: true, speed: "normal", bounce: true, hideDelayMs: 500 },
  },
  statusArea: {
    enabled: true,
    idleDisplay: "visible",
    items: ["tray", "bluetooth", "network", "sound", "battery", "clock"],
    batteryPercent: true,
    volumePercent: true,
    clockDate: false,
    nightLight: false,
    nightLightWarmth: 50,
    appearance: { theme: "dark", material: "solid", accent: "ember", customAccent: null, surfaceColor: null, compactFollowsTheme: false },
    showShape: true,
    glow: true,
  },
  desktop: {
    enabled: true,
    displayMode: "fixed",
    allScreens: false,
    hotkey: "Alt+Shift+Space",
    locked: false,
    hideIcons: false,
    weather: PREVIEW_WEATHER,
    lyrics: { language: "" },
    appearance: { theme: "dark", material: "solid", accent: "ember", customAccent: null, surfaceColor: null, compactFollowsTheme: false },
    transition: previewDesktopTransition(),
    speed: "normal",
  },
  windowEffects: { genie: false, wobble: false },
  displays: {
    enabled: true,
    linkBrightness: false,
    unlinked: [],
    presets: [],
    evening: { enabled: false, startMinutes: 1200, endMinutes: 420, screens: {} },
  },
};

function previewResult(kind: ResultKind, title: string, subtitle: string, matchIndices: number[] = []): SearchResult {
  const onDisk = kind === "app" || kind === "file" || kind === "folder";
  return {
    id: `${kind}:${title}`,
    kind,
    title,
    subtitle,
    target: title,
    iconTarget: kind === "app" ? previewIconTarget(title) : null,
    location: onDisk ? `C:\\Preview\\${title}` : null,
    pinned: title === "Visual Studio Code",
    matchIndices,
  };
}

function fuzzyIndices(text: string, query: string): number[] | null {
  const lowerText = text.toLowerCase();
  const indices: number[] = [];
  let cursor = 0;
  for (const character of query.toLowerCase()) {
    if (character === " ") continue;
    const found = lowerText.indexOf(character, cursor);
    if (found === -1) return null;
    indices.push(found);
    cursor = found + 1;
  }
  return indices;
}

/** "a op b" only: the real calculator lives in Rust. */
function evaluateSimpleExpression(expression: string): number | null {
  const match = /^(-?\d+(?:\.\d+)?)\s*([+\-*/])\s*(-?\d+(?:\.\d+)?)$/.exec(expression);
  if (!match) return null;
  const [, left, operator, right] = match;
  const a = Number(left);
  const b = Number(right);
  const operations: Record<string, number> = { "+": a + b, "-": a - b, "*": a * b, "/": b === 0 ? NaN : a / b };
  const result = operations[operator ?? ""];
  return result !== undefined && Number.isFinite(result) ? result : null;
}

function previewSearch(query: string): SearchSection[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const sections: SearchSection[] = [];

  const value = evaluateSimpleExpression(trimmed);
  if (value !== null) {
    sections.push({ id: "calculator", items: [previewResult("calculator", String(Number(value.toFixed(10))), `${trimmed} =`)] });
  }

  const apps = PREVIEW_APPS.flatMap((name) => {
    const indices = fuzzyIndices(name, trimmed);
    return indices ? [previewResult("app", name, "Application", indices)] : [];
  });
  const files = trimmed.length < 2 ? [] : PREVIEW_FILES.flatMap((file) => {
    const indices = fuzzyIndices(file.name, trimmed);
    return indices ? [previewResult(file.folder ? "folder" : "file", file.name, file.parent, indices)] : [];
  });

  const [topHit, ...otherApps] = apps;
  if (topHit) sections.push({ id: "topHit", items: [topHit] });
  if (otherApps.length) sections.push({ id: "applications", items: otherApps.slice(0, 5) });
  const folders = files.filter((file) => file.kind === "folder");
  const documents = files.filter((file) => file.kind === "file");
  if (folders.length) sections.push({ id: "folders", items: folders });
  if (documents.length) sections.push({ id: "files", items: documents });
  sections.push({ id: "web", items: [previewResult("web", trimmed, "Search with Google")] });
  return sections;
}

const PREVIEW_AUDIO_BANDS = 15;

const PREVIEW_AVAILABLE_UPDATE: UpdateState = {
  status: "available",
  version: "0.2.0",
  notes: "Audio bars in the folded notch follow the sound.\nA placeholder cover when the player sends none.",
  publishedAtMs: Date.parse("2026-11-26T10:00:00Z"),
};

function previewUpdateState(): UpdateState {
  const requested = new URLSearchParams(location.search).get("update");
  if (requested === "available") return PREVIEW_AVAILABLE_UPDATE;
  if (requested === "failed") return { status: "failed", message: "Cannot check for updates. Check your internet connection." };
  if (requested === "upToDate") return { status: "upToDate" };
  return { status: "idle" };
}

export function createPreviewBackend(): Backend {
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  let snapshot: SettingsSnapshot = {
    settings: DEFAULT_SETTINGS,
    status: { hotkeyError: null, desktopHotkeyError: null, appsIndexed: 214, filesIndexed: 48_213, indexingFiles: false, version: "0.2.0", devBuild: false, windowEffectsUnavailable: false },
    systemAccentColor: "#0078d4",
    effectiveLanguage: new URLSearchParams(location.search).get("lang") === "fr" ? "fr" : "en",
  };

  let media: NowPlaying | null = previewTrack();

  const emit = (event: string, payload: unknown) => {
    listeners.get(event)?.forEach((handler) => handler(payload));
  };
  // Lets the preview be driven from the console: l8PreviewEmit("notch:brightness", { level: 60 }).
  (window as unknown as { l8PreviewEmit?: typeof emit }).l8PreviewEmit = emit;
  const setMedia = (next: NowPlaying | null) => {
    media = next;
    emit("media:changed", media);
  };

  // Fake audio for the bars: a few drifting sines, louder in the bass.
  let audioTimer: number | undefined;
  // `l8Preview.setRemoteAudio(true)`: media "plays" on a phone, the PC hears nothing.
  let remoteAudio = false;
  const setRemoteAudio = (remote: boolean) => {
    remoteAudio = remote;
  };
  const setAudioBars = (visible: boolean) => {
    window.clearInterval(audioTimer);
    audioTimer = undefined;
    if (!visible) {
      emit("media:levels", new Array(PREVIEW_AUDIO_BANDS).fill(0));
      return;
    }
    audioTimer = window.setInterval(() => {
      if (remoteAudio) {
        emit("media:levels", new Array(PREVIEW_AUDIO_BANDS).fill(0));
        return;
      }
      const time = performance.now() / 1000;
      const beat = Math.max(0, Math.sin(time * Math.PI * 2 * 1.9)) ** 6;
      const levels = Array.from({ length: PREVIEW_AUDIO_BANDS }, (_, band) => {
        const wave = 0.5 + 0.5 * Math.sin(time * (2.3 + band * 0.7) + band * 1.3);
        const weight = 1 - band / (PREVIEW_AUDIO_BANDS * 1.4);
        const level = (0.25 + 0.55 * wave + 0.35 * beat * (band < 4 ? 1 : 0.3)) * weight;
        return Math.round(Math.min(1, level) * 255);
      });
      emit("media:levels", levels);
    }, 33);
  };

  // `?update=available|failed|upToDate` opens the settings on that state.
  let updateState: UpdateState = previewUpdateState();
  const setUpdateState = (next: UpdateState) => {
    updateState = next;
    emit("update:state", next);
  };

  const timer = createPreviewTimer(() => snapshot.settings.timer, emit);
  const recents = createPreviewRecents(emit);
  const displays = createPreviewDisplays(emit);
  const dock = createPreviewDock(emit);
  const status = createPreviewStatusArea(emit);
  const desktop = createPreviewDesktop(emit, () => snapshot.settings.desktop.displayMode);
  let eveningActive = false;

  const startApps = () => PREVIEW_APPS.map((name) => previewResult("app", name, "Application"));
  const start = { open: () => openPreviewStart(emit, startApps()), close: () => closePreviewStart(emit) };
  (window as unknown as { l8Preview: unknown }).l8Preview = { emit, setMedia, previewTrack, setRemoteAudio, setUpdateState, timer, recents, displays, dock, status, desktop, start };

  return {
    search: async (query) => previewSearch(query),
    frequentItems: async () => PREVIEW_APPS.slice(0, 6).map((name) => previewResult("app", name, "Application")),
    executeResult: async (result, action) => {
      console.info("[preview] execute", action, result.title);
      return { type: "done", message: `Preview: ${action}`, refresh: false };
    },
    resolveIcon: async (target) => previewIcon(target),
    notchState: async () => ({ isOpen: new URLSearchParams(location.search).get("state") === "open" }),
    notchCollapse: async () => emit("notch:closed", null),
    getWallpaper: async () => (new URLSearchParams(location.search).get("window") === "desktop" ? PREVIEW_WALLPAPER : null),
    mediaState: async () => media,
    mediaCommand: async (request) => {
      if (!media) return;
      const now = Date.now();
      const position = media.playing ? media.positionMs + (now - media.updatedAtMs) : media.positionMs;
      if (request.type === "togglePlayPause") setMedia({ ...media, playing: !media.playing, positionMs: position, updatedAtMs: now });
      if (request.type === "seek") setMedia({ ...media, positionMs: request.positionMs, updatedAtMs: now });
      if (request.type === "setShuffle") setMedia({ ...media, shuffle: request.active });
      if (request.type === "setRepeat") setMedia({ ...media, repeat: request.mode });
      if (request.type === "next" || request.type === "previous") setMedia({ ...media, positionMs: 0, updatedAtMs: now });
    },
    mediaOpenSource: async () => console.info("[preview] open player"),
    audioBarsSetVisible: async (visible) => setAudioBars(visible),
    quickAccentPreview: async (languages) => {
      const french: AccentPreviewRow[] = [
        { letter: "a", characters: ["à", "â", "æ", "ä"] },
        { letter: "c", characters: ["ç"] },
        { letter: "e", characters: ["é", "è", "ê", "ë"] },
        { letter: "i", characters: ["î", "ï"] },
        { letter: "o", characters: ["ô", "œ", "ö"] },
        { letter: "u", characters: ["ù", "û", "ü"] },
        { letter: "y", characters: ["ÿ"] },
      ];
      return languages.length === 1 && languages[0] === "fr" ? french : [...french, { letter: "n", characters: ["ñ", "ń", "ň"] }];
    },
    updateState: async () => updateState,
    updateCheck: async () => {
      setUpdateState({ status: "checking" });
      await new Promise((resolve) => window.setTimeout(resolve, 700));
      setUpdateState(PREVIEW_AVAILABLE_UPDATE);
      return updateState;
    },
    updateInstall: async () => {
      const totalBytes = 9_600_000;
      for (let downloadedBytes = 0; downloadedBytes <= totalBytes; downloadedBytes += totalBytes / 40) {
        setUpdateState({ status: "downloading", version: "0.2.0", downloadedBytes, totalBytes });
        await new Promise((resolve) => window.setTimeout(resolve, 80));
      }
      setUpdateState({ status: "installing", version: "0.2.0" });
    },
    timerState: async () => timer.snapshot(),
    timerCommand: async (request) => timer.apply(request),
    notchSetLayout: async () => undefined,
    notchSetNotice: async () => undefined,
    notchPlayNoticeSound: async () => console.info("[preview] notice sound"),
    openUpdatesSettings: async () => console.info("[preview] open the Updates settings"),
    dockState: async () => dock.snapshot(),
    dockActivate: async (id) => dock.activate(id),
    dockOpenStart: async () => console.info("[preview] open the Start panel"),
    dockReady: async () => undefined,
    dockContextMenu: async (id) => console.info("[preview] dock menu", id),
    dockShowPreviews: async (id) => console.info("[preview] previews", id),
    dockHidePreviews: async () => console.info("[preview] hide the previews"),
    dockPopoverReady: async () => start.open(),
    dockPopoverLayout: async () => undefined,
    dockPopoverClose: async () => undefined,
    dockPopoverAction: async (action) => console.info("[preview] menu action", action),
    dockPopoverJump: async (category, item) => console.info("[preview] jump", category, item),
    dockPreviewWindow: async (handle, close) => console.info("[preview] window", handle, close),
    dockStartMenu: async () => console.info("[preview] Start menu"),
    startOpenRecent: async (id) => console.info("[preview] open the recent app", id),
    startImage: previewStartImage,
    startOpenSettings: async () => console.info("[preview] open the Start settings"),
    startAllApps: async () => PREVIEW_APPS.map((name) => previewResult("app", name, "Application")),
    dockStartAction: async (action) => console.info("[preview] Start action", action),
    dockDesktops: async () => console.info("[preview] desktops"),
    dockSwitchDesktop: async (index) => console.info("[preview] desktop", index),
    dockNewDesktop: async () => console.info("[preview] new desktop"),
    dockSetOrder: async (keys: string[], pinnedCount: number) => console.info("[preview] set order", keys, pinnedCount),
    dockGroupApps: async (source: string, target: string) => console.info("[preview] group", source, target),
    dockOpenGroup: async (group: string) => console.info("[preview] open group", group),
    dockSuspendGroup: async () => undefined,
    dockResumeGroup: async () => undefined,
    dockItemMenu: async (kind: string, id: string) => console.info("[preview] item menu", kind, id),
    dockMemberMenu: async (id: string) => console.info("[preview] member menu", id),
    dockMemberMenuClosed: async () => undefined,
    dockOpenStackGroup: async (group: string) => console.info("[preview] open stack group", group),
    dockSetStackOrder: async (keys: string[]) => console.info("[preview] stack order", keys),
    dockGroupStacks: async (source: string, target: string) => console.info("[preview] group stacks", source, target),
    dockStackEntries: async (path: string) =>
      ["Invoice-2026.pdf", "Screenshot 12.png", "setup-installer.exe", "notes.txt", "Photos"].map((name) => ({
        name,
        path: `${path}\\${name}`,
        isDir: name === "Photos",
      })),
    dockStackAction: async (path: string, action: string) => console.info("[preview] stack action", path, action),
    dockShowLabel: async (text: string) => console.info("[preview] label", text),
    dockHideLabel: async () => undefined,
    dockItemAction: async (action: string) => console.info("[preview] item action", action),
    dockNewWindow: async (id: string) => console.info("[preview] new window", id),
    dockOpenStack: async (index: number) => console.info("[preview] open stack", index),
    dockStackOpen: async (path: string) => console.info("[preview] open", path),
    dockCloseDesktop: async (index: number) => console.info("[preview] close desktop", index),
    dockTaskView: async () => console.info("[preview] Task View"),
    dockVolume: async (steps) => {
      previewVolume = Math.min(1, Math.max(0, previewVolume + steps * 0.02));
      return { level: previewVolume, muted: false };
    },
    dockSetWidth: async () => undefined,
    dockSetIcons: async () => undefined,
    statusAreaState: () => status.snapshot(),
    statusAreaReady: async () => undefined,
    statusAreaLayout: async () => undefined,
    statusAreaSetPowerMode: (mode) => status.setPowerMode(mode),
    statusAreaOpenSystemPage: async (page) => console.info("[preview] Windows settings", page),
    statusAreaSetVolume: (flow, volume) => status.setEndpointVolume(flow, volume),
    statusAreaSetMute: (flow, muted) => status.setEndpointMute(flow, muted),
    statusAreaSetDefaultDevice: (id) => status.setDefaultDevice(id),
    statusAreaWatchMixer: (watched) => status.watchMixer(watched),
    statusAreaSetAppVolume: (id, volume) => status.setAppVolume(id, volume),
    statusAreaSetAppMute: (id, muted) => status.setAppMute(id, muted),
    statusAreaTrayClick: (id, click) => status.trayClick(id, click),
    statusAreaSetBluetooth: (on) => status.setBluetooth(on),
    statusAreaSetNightLight: (on) => status.setQuick({ nightLight: on }),
    statusAreaSetNightLightWarmth: (warmth) => status.setQuick({ nightLightWarmth: warmth }),
    statusAreaSetAirplaneMode: (on) => status.setQuick({ airplaneMode: on }),
    statusAreaSetDoNotDisturb: (on) => status.setQuick({ doNotDisturb: on }),
    statusAreaSetHotspot: (on) => status.setQuick({ hotspot: on }),
    statusAreaNextKeyboardLayout: () => status.nextKeyboardLayout(),
    statusAreaProjectScreen: async (mode) => console.info("[preview] project screen", mode),
    statusAreaSetItems: async (items) => {
      snapshot = { ...snapshot, settings: { ...snapshot.settings, statusArea: { ...snapshot.settings.statusArea, items } } };
      emit("settings:changed", snapshot);
    },
    statusAreaWatchNetworks: (watched) => status.watchNetworks(watched),
    statusAreaConnectWifi: (_adapter, ssid) => status.connectWifi(ssid),
    statusAreaDisconnectWifi: () => status.disconnectWifi(),
    statusAreaSetWifi: (_adapter, on) => status.setWifi(on),
    desktopState: async () => desktop.snapshot(),
    desktopReady: async () => desktop.ready(),
    desktopSettled: async () => console.info("[preview] widgets settled"),
    desktopHitArea: async () => undefined,
    desktopSaveLayout: async (widgets) => desktop.save(widgets),
    desktopSetEditing: async (editing) => desktop.setEditing(editing),
    desktopSendBack: async () => desktop.sendBack(),
    desktopItems: async () => desktop.items(),
    desktopOpenItem: async (target) => console.info("[preview] open", target),
    desktopOpenSettings: async () => console.info("[preview] open the widgets' settings"),
    desktopSwellNotch: async () => undefined,
    desktopVitals: async () => desktop.vitals(),
    desktopDrives: async () => desktop.drives(),
    desktopPower: async () => desktop.power(),
    lyricsFor: async (track) => previewLyrics(track),
    lyricsTranslate: async (lines, language) => previewTranslation(lines, language),
    weatherForecast: async () => desktop.forecast(snapshot.settings.desktop.weather),
    weatherSearch: async (query) => desktop.searchPlaces(query),
    recentsList: async () => recents.list(),
    displaysList: async () => displays.list(),
    displaysRefresh: async () => displays.refresh(),
    displaysSet: async (id, control, value) => displays.set(id, control, value),
    displaysTurnOff: async () => console.info("[preview] screens off"),
    displaysRetry: async (id) => displays.retry(id),
    displaysApplyPreset: async (id) => console.info("[preview] apply display preset", id),
    displaysTryEvening: async (on) => {
      eveningActive = on;
    },
    displaysEveningActive: async () => eveningActive,
    recentsCopy: async (id) => recents.copy(id),
    recentsOpen: async (id) => console.info("[preview] open recent", id),
    recentsDrag: async (id) => console.info("[preview] drag recent", id),
    recentsRemove: async (id) => recents.remove(id),
    recentsClear: async () => recents.clear(),
    recentsPin: async (id, pinned) => recents.pin(id, pinned),
    getSettings: async () => snapshot,
    updateSettings: async (settings) => {
      snapshot = { ...snapshot, settings };
      emit("settings:changed", snapshot);
      return snapshot;
    },
    rebuildIndex: async () => console.info("[preview] rebuild index"),
    openSettings: async () => console.info("[preview] open settings"),
    settingsWindowReady: async () => undefined,
    quitApp: async () => console.info("[preview] quit"),
    listen: async <T,>(event: string, handler: (payload: T) => void): Promise<Unlisten> => {
      const handlers = listeners.get(event) ?? new Set();
      const wrapped = handler as (payload: unknown) => void;
      handlers.add(wrapped);
      listeners.set(event, handlers);
      return () => handlers.delete(wrapped);
    },
  };
}
