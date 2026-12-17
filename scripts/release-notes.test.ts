import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");

/**
 * The release workflow publishes `release-notes.md` as is, on the GitHub release and in
 * Settings › Updates: notes left over from the previous version would ship with the new one.
 */
describe("release-notes.md", () => {
  test("opens with the version in package.json", () => {
    const { version } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string };
    const firstLine = readFileSync(join(ROOT, "release-notes.md"), "utf8").split(/\r?\n/, 1)[0] ?? "";
    expect(firstLine).toStartWith(`L8 Toolkit ${version} `);
  });
});
