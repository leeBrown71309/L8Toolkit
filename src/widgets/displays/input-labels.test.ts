import { describe, expect, test } from "bun:test";

import { inputCode, inputName } from "./input-labels";

describe("input sources", () => {
  test("standard connectors have a name", () => {
    expect(inputName(0x11)).toBe("HDMI 1");
    expect(inputName(0x0f)).toBe("DisplayPort 1");
    expect(inputName(0x1b)).toBe("USB-C");
  });

  test("unknown ones fall back to their code", () => {
    expect(inputName(0x1a)).toBeNull();
    expect(inputCode(0x1a)).toBe("0x1A");
    expect(inputCode(0x05)).toBe("0x05");
  });
});
