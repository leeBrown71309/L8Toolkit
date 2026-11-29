/**
 * Names of the input sources a monitor reports over DDC/CI (MCCS VCP 0x60).
 * Connector names are the same in every language; unknown values get a
 * translated "Input 0x1A" from the caller.
 */
const INPUT_NAMES: Record<number, string> = {
  0x01: "VGA 1",
  0x02: "VGA 2",
  0x03: "DVI 1",
  0x04: "DVI 2",
  0x0f: "DisplayPort 1",
  0x10: "DisplayPort 2",
  0x11: "HDMI 1",
  0x12: "HDMI 2",
  // Not in the standard, but what most monitors with a USB-C input use.
  0x1b: "USB-C",
};

export function inputName(value: number): string | null {
  return INPUT_NAMES[value] ?? null;
}

/** "0x1A", for inputs without a known name. */
export function inputCode(value: number): string {
  return `0x${value.toString(16).toUpperCase().padStart(2, "0")}`;
}
