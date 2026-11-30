import type { PowerMode, PowerStatus, StatusAreaSnapshot } from "./types";

type Emit = (event: string, payload: unknown) => void;

/**
 * Status area state for `?window=status-area` in a browser.
 * Console: `l8Preview.status.setBattery(12, false)`, `l8Preview.status.unplug()`,
 * `l8Preview.status.noBattery()` for a desktop PC.
 */
export function createPreviewStatusArea(emit: Emit) {
  let power: PowerStatus | null = {
    battery: { percent: 76, charging: false, secondsLeft: 3 * 3600 + 25 * 60 },
    onMains: false,
    saverOn: false,
    mode: "balanced",
  };

  const publish = () => emit("status-area:power", power);

  return {
    snapshot: async (): Promise<StatusAreaSnapshot> => ({ power }),
    setPowerMode: async (mode: PowerMode) => {
      if (!power) return;
      power = { ...power, mode };
      publish();
    },
    setBattery(percent: number, charging: boolean) {
      power = {
        battery: { percent, charging, secondsLeft: charging ? null : Math.round(percent * 160) },
        onMains: charging,
        saverOn: percent <= 20 && !charging,
        mode: power?.mode ?? "balanced",
      };
      publish();
    },
    unplug() {
      this.setBattery(power?.battery?.percent ?? 80, false);
    },
    noBattery() {
      power = { battery: null, onMains: true, saverOn: false, mode: "balanced" };
      publish();
    },
  };
}
