/**
 * Color presets a monitor lists over DDC/CI (MCCS VCP 0x14). Temperatures
 * read the same in every language; the caller translates the others.
 */
export type ColorPresetName = { kelvin: string } | { key: "srgb" | "native" } | { user: number } | null;

const KELVIN: Record<number, number> = {
  0x03: 4000,
  0x04: 5000,
  0x05: 6500,
  0x06: 7500,
  0x07: 8200,
  0x08: 9300,
  0x09: 10000,
  0x0a: 11500,
};

export function colorPresetName(value: number): ColorPresetName {
  if (value === 0x01) return { key: "srgb" };
  if (value === 0x02) return { key: "native" };
  const kelvin = KELVIN[value];
  if (kelvin) return { kelvin: `${kelvin.toLocaleString("en-US").replace(",", " ")} K` };
  // 0x0B to 0x0D: the monitor's own "User 1" to "User 3".
  if (value >= 0x0b && value <= 0x0d) return { user: value - 0x0a };
  return null;
}
