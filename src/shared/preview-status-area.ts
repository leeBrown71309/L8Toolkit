import { previewAppIcon, previewIconTarget } from "./preview-icons";
import type {
  AppAudio,
  AudioFlow,
  BluetoothSnapshot,
  NetworkSnapshot,
  PowerMode,
  PowerStatus,
  QuickSettings,
  SoundSnapshot,
  StatusAreaSnapshot,
  TrayClick,
  TrayIconView,
  WifiNetwork,
  WifiScan,
} from "./types";

type Emit = (event: string, payload: unknown) => void;

/** Sample devices and apps for the browser preview. */
const PREVIEW_SOUND: SoundSnapshot = {
  output: { deviceId: "speakers", volume: 0.46, muted: false },
  input: { deviceId: "array-mic", volume: 0.8, muted: false },
  outputs: [
    { id: "headphones", name: "Headphones (USB Audio)" },
    { id: "monitor", name: "Monitor (HDMI Audio)" },
    { id: "speakers", name: "Speakers (High Definition Audio)" },
  ],
  inputs: [
    { id: "array-mic", name: "Microphone Array (High Definition Audio)" },
    { id: "headset-mic", name: "Headset Microphone (USB Audio)" },
  ],
};

const PREVIEW_APPS: AppAudio[] = [
  { id: "chrome", name: "Google Chrome", executable: previewIconTarget("Google Chrome"), system: false, volume: 1, muted: false, playing: true },
  { id: "discord", name: "Discord", executable: previewIconTarget("Discord"), system: false, volume: 0.62, muted: false, playing: false },
  { id: "steam", name: "Steam", executable: previewIconTarget("Steam"), system: false, volume: 0.8, muted: false, playing: true },
  { id: "system", name: "", executable: null, system: true, volume: 0.5, muted: false, playing: false },
];

const PREVIEW_NETWORKS: WifiNetwork[] = [
  { ssid: "Home Network", signal: 82, secured: true, connected: true, known: true },
  { ssid: "Home Network 5G", signal: 64, secured: true, connected: false, known: true },
  { ssid: "Neighbour", signal: 41, secured: true, connected: false, known: false },
  { ssid: "Cafe Guest", signal: 23, secured: false, connected: false, known: false },
];

/** A plain rounded square in a color: the tray icon when this PC has no real one. */
function previewTrayIcon(color: string, letter: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" rx="8" fill="${color}"/><text x="16" y="22" font-family="sans-serif" font-size="16" font-weight="700" fill="white" text-anchor="middle">${letter}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** Background apps of the preview: the app's real icon when available, see preview-icons.ts. */
const PREVIEW_TRAY_APPS = [
  { id: "discord", app: "Discord", tooltip: "Discord", color: "#5b6ee1" },
  { id: "onedrive", app: "OneDrive", tooltip: "OneDrive — Up to date", color: "#2f9bde" },
  { id: "steam", app: "Steam", tooltip: "Steam", color: "#3a3f4b" },
  { id: "epic", app: "Epic Games Launcher", tooltip: "Epic Games Launcher", color: "#2b2b2b" },
  { id: "whatsapp", app: "WhatsApp", tooltip: "WhatsApp", color: "#2fa36b" },
];

async function previewTray(): Promise<TrayIconView[]> {
  return Promise.all(
    PREVIEW_TRAY_APPS.map(async ({ id, app, tooltip, color }) => ({
      id,
      tooltip,
      icon: (await previewAppIcon(app)) ?? previewTrayIcon(color, app.slice(0, 1)),
    })),
  );
}

/**
 * Status area state for `?window=status-area` in a browser.
 * Console: `l8Preview.status.setBattery(12, false)`, `l8Preview.status.unplug()`,
 * `l8Preview.status.noBattery()` for a desktop PC, `l8Preview.status.setVolume(0.2)`.
 */
export function createPreviewStatusArea(emit: Emit) {
  let power: PowerStatus | null = {
    battery: { percent: 76, charging: false, secondsLeft: 3 * 3600 + 25 * 60 },
    onMains: false,
    saverOn: false,
    mode: "balanced",
  };
  let sound: SoundSnapshot = structuredClone(PREVIEW_SOUND);
  let apps: AppAudio[] = structuredClone(PREVIEW_APPS);
  let networks: WifiNetwork[] = structuredClone(PREVIEW_NETWORKS);
  let bluetooth: BluetoothSnapshot = {
    available: true,
    on: true,
    devices: [
      { id: "buds", name: "Wireless Earbuds", connected: true },
      { id: "mouse", name: "Travel Mouse", connected: false },
      { id: "keyboard", name: "Desk Keyboard", connected: false },
    ],
  };
  let quick: QuickSettings = {
    nightLight: false,
    nightLightWarmth: 50,
    airplaneMode: false,
    doNotDisturb: false,
    keyboard: { code: "FR", name: "Français (France)", count: 2 },
    vpn: [],
    hotspot: false,
  };
  const publishQuick = () => emit("status-area:quick", quick);
  let network: NetworkSnapshot = {
    adapters: [],
    kind: "wifi",
    internet: true,
    wifiAdapter: true,
    wifiOn: true,
    ssid: "Home Network",
    signal: 82,
    locationBlocked: false,
  };

  // Two adapters, as with a laptop's own card and a USB key; the first one connects.
  const withAdapters = (state: NetworkSnapshot): NetworkSnapshot => ({
    ...state,
    adapters: [
      {
        id: "card",
        name: "Wi-Fi",
        description: "Wireless network card",
        radioOn: state.wifiOn,
        connected: state.kind === "wifi",
        ssid: state.ssid,
        signal: state.signal,
      },
      { id: "usb", name: "Wi-Fi 2", description: "USB wireless adapter", radioOn: true, connected: false, ssid: null, signal: null },
    ],
  });
  network = withAdapters(network);
  const publishNetwork = () => {
    network = withAdapters(network);
    emit("status-area:network", network);
    emit("status-area:networks", { networks: network.wifiOn ? networks : [], locationBlocked: false });
  };
  const publishPower = () => emit("status-area:power", power);
  const publishSound = () => emit("status-area:sound", sound);
  const publishApps = () => emit("status-area:apps", apps);

  const endpointKey = (flow: AudioFlow) => (flow === "output" ? "output" : "input");

  return {
    snapshot: async (): Promise<StatusAreaSnapshot> => ({
      power,
      sound: { ...sound, apps: [] },
      network,
      tray: await previewTray(),
      bluetooth,
      quick,
    }),
    setQuick: async (patch: Partial<QuickSettings>) => {
      quick = { ...quick, ...patch };
      publishQuick();
    },
    nextKeyboardLayout: async () => {
      const french = quick.keyboard.code === "FR";
      quick = {
        ...quick,
        keyboard: { code: french ? "EN" : "FR", name: french ? "English (United States)" : "Français (France)", count: 2 },
      };
      publishQuick();
    },
    setBluetooth: async (on: boolean) => {
      bluetooth = { ...bluetooth, on, devices: bluetooth.devices.map((device) => ({ ...device, connected: on && device.connected })) };
      emit("status-area:bluetooth", bluetooth);
    },
    trayClick: async (id: string, click: TrayClick) => console.info("[preview] tray click", id, click),
    watchNetworks: async (watched: boolean): Promise<WifiScan> => ({
      networks: watched && network.wifiOn ? networks : [],
      locationBlocked: false,
    }),
    connectWifi: async (ssid: string) => {
      const target = networks.find((candidate) => candidate.ssid === ssid);
      networks = networks.map((candidate) => ({ ...candidate, connected: candidate.ssid === ssid }));
      network = { ...network, kind: "wifi", internet: true, ssid, signal: target?.signal ?? 50 };
      publishNetwork();
    },
    disconnectWifi: async () => {
      networks = networks.map((candidate) => ({ ...candidate, connected: false }));
      network = { ...network, kind: "offline", internet: false, ssid: null, signal: null };
      publishNetwork();
    },
    setWifi: async (on: boolean) => {
      network = on
        ? { ...network, wifiOn: true }
        : { ...network, wifiOn: false, kind: "offline", internet: false, ssid: null, signal: null };
      publishNetwork();
    },
    setPowerMode: async (mode: PowerMode) => {
      if (!power) return;
      power = { ...power, mode };
      publishPower();
    },
    setEndpointVolume: async (flow: AudioFlow, volume: number) => {
      const endpoint = sound[endpointKey(flow)];
      if (!endpoint) return;
      sound = { ...sound, [endpointKey(flow)]: { ...endpoint, volume, muted: false } };
      publishSound();
    },
    setEndpointMute: async (flow: AudioFlow, muted: boolean) => {
      const endpoint = sound[endpointKey(flow)];
      if (!endpoint) return;
      sound = { ...sound, [endpointKey(flow)]: { ...endpoint, muted } };
      publishSound();
    },
    setDefaultDevice: async (id: string) => {
      const flow: AudioFlow = sound.outputs.some((device) => device.id === id) ? "output" : "input";
      const endpoint = sound[endpointKey(flow)];
      sound = { ...sound, [endpointKey(flow)]: { volume: endpoint?.volume ?? 0.5, muted: false, deviceId: id } };
      publishSound();
    },
    watchMixer: async (watched: boolean) => (watched ? apps : []),
    setAppVolume: async (id: string, volume: number) => {
      apps = apps.map((app) => (app.id === id ? { ...app, volume, muted: false } : app));
      publishApps();
    },
    setAppMute: async (id: string, muted: boolean) => {
      apps = apps.map((app) => (app.id === id ? { ...app, muted } : app));
      publishApps();
    },
    setVolume(volume: number) {
      void this.setEndpointVolume("output", volume);
    },
    setBattery(percent: number, charging: boolean) {
      power = {
        battery: { percent, charging, secondsLeft: charging ? null : Math.round(percent * 160) },
        onMains: charging,
        saverOn: percent <= 20 && !charging,
        mode: power?.mode ?? "balanced",
      };
      publishPower();
    },
    unplug() {
      this.setBattery(power?.battery?.percent ?? 80, false);
    },
    noBattery() {
      power = { battery: null, onMains: true, saverOn: false, mode: "balanced" };
      publishPower();
    },
  };
}
