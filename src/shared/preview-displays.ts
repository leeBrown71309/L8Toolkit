import type { DisplayControl, DisplayView } from "./types";

type Emit = (event: string, payload: unknown) => void;

/**
 * Browser-preview screens: a laptop panel, a DDC/CI monitor with speakers
 * and three inputs, and one that does not answer. `l8Preview.displays.block()`
 * shows the "set aside after a crash" state.
 */
export function createPreviewDisplays(emit: Emit) {
  let displays: DisplayView[] = [
    {
      id: "internal",
      name: "",
      internal: true,
      primary: true,
      status: "ready",
      brightness: 80,
      contrast: null,
      volume: null,
      muted: null,
      input: null,
      inputs: [],
      colorPreset: null,
      colorPresets: [],
    },
    {
      id: "dell",
      name: "DELL U2723QE",
      internal: false,
      primary: false,
      status: "ready",
      brightness: 49,
      contrast: 75,
      volume: 30,
      muted: false,
      input: 0x0f,
      inputs: [0x0f, 0x11, 0x1b],
      colorPreset: 0x05,
      colorPresets: [0x01, 0x04, 0x05, 0x08, 0x0b],
    },
    {
      id: "tv",
      name: "LG TV SSCR2",
      internal: false,
      primary: false,
      status: "unsupported",
      brightness: null,
      contrast: null,
      volume: null,
      muted: null,
      input: null,
      inputs: [],
      colorPreset: null,
      colorPresets: [],
    },
  ];
  const publish = () => emit("displays:changed", displays);
  const update = (id: string, patch: Partial<DisplayView>) => {
    displays = displays.map((display) => (display.id === id ? { ...display, ...patch } : display));
  };

  return {
    list: () => displays,
    refresh: () => {
      window.setTimeout(publish, 300);
    },
    set: (id: string, control: DisplayControl, value: number) => {
      if (control === "mute") update(id, { muted: value !== 0 });
      else if (control === "input") update(id, { input: value });
      else if (control === "colorPreset") update(id, { colorPreset: value });
      else update(id, { [control]: value });
    },
    retry: (id: string) => {
      update(id, { status: "ready" });
      publish();
    },
    block: () => {
      update("dell", { status: "blocked" });
      publish();
    },
  };
}
