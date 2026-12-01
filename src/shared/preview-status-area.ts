import type { AppAudio, AudioFlow, PowerMode, PowerStatus, SoundSnapshot, StatusAreaSnapshot } from "./types";

type Emit = (event: string, payload: unknown) => void;

/** Generic devices and apps for the browser preview (no brands). */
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
  { id: "browser", name: "Browser", executable: null, system: false, volume: 1, muted: false, playing: true },
  { id: "chat", name: "Chat", executable: null, system: false, volume: 0.62, muted: false, playing: false },
  { id: "player", name: "Music Player", executable: null, system: false, volume: 0.8, muted: false, playing: true },
  { id: "system", name: "", executable: null, system: true, volume: 0.5, muted: false, playing: false },
];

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

  const publishPower = () => emit("status-area:power", power);
  const publishSound = () => emit("status-area:sound", sound);
  const publishApps = () => emit("status-area:apps", apps);

  const endpointKey = (flow: AudioFlow) => (flow === "output" ? "output" : "input");

  return {
    snapshot: async (): Promise<StatusAreaSnapshot> => ({ power, sound: { ...sound, apps: [] } }),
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
