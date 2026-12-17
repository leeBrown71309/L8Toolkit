/** Which line is sung, and how large it can be written. Pure. */
import type { LyricLine, LyricWord } from "../../../shared/types";
import type { WidgetFont } from "./fonts";

/** A line lights up a little before it is sung: the eye needs that time. */
const LEAD_MS = 220;

/** The line sung at that moment; -1 before the first one. */
export function lineAt(lines: readonly LyricLine[], positionMs: number): number {
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((lines[middle]?.atMs ?? 0) <= positionMs + LEAD_MS) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/** How long until another line is sung; null after the last one. */
export function untilNextLine(lines: readonly LyricLine[], positionMs: number): number | null {
  const next = lines[lineAt(lines, positionMs) + 1];
  return next ? Math.max(0, next.atMs - LEAD_MS - positionMs) : null;
}

/** A voice says about that many letters a second when nothing tells its pace. */
const MS_PER_LETTER = 78;
const SHORTEST_LINE_MS = 700;

/**
 * The words of a line with their times. Those of the song when it has them;
 * otherwise an even pace, which stops before a long silence.
 */
export function timedWords(line: LyricLine, nextAtMs: number | null): LyricWord[] {
  if (line.words.length > 0) return line.words;
  // The space stays with its word, as in the timed ones.
  const pieces = line.text.match(/\S+\s*/g) ?? [];
  const room = nextAtMs === null ? Infinity : (nextAtMs - line.atMs) * 0.92;
  const duration = Math.min(room, Math.max(SHORTEST_LINE_MS, line.text.length * MS_PER_LETTER));
  const perLetter = duration / Math.max(1, line.text.length);
  let atMs = line.atMs;
  return pieces.map((text) => {
    const word = { atMs, endMs: atMs + text.length * perLetter, text };
    atMs = word.endMs;
    return word;
  });
}

const LINE_HEIGHT = 1.14;
/** Some sentences have more wide letters than others. */
const SAFETY = 1.06;

/** Rows a text takes when a row holds that many letters; null when a word alone is longer. */
export function rowsOf(text: string, lettersPerRow: number): number | null {
  let rows = 1;
  let used = 0;
  for (const { length } of text.split(/\s+/)) {
    if (length > lettersPerRow) return null;
    const after = used === 0 ? length : used + 1 + length;
    if (after <= lettersPerRow) {
      used = after;
    } else {
      rows += 1;
      used = length;
    }
  }
  return rows;
}

/** The largest size (px) at which a text holds in a box, once wrapped. */
export function fitText(
  text: string,
  font: WidgetFont,
  box: { width: number; height: number },
  { smallest, largest }: { smallest: number; largest: number },
): number {
  for (let size = largest; size > smallest; size -= 1) {
    const rows = rowsOf(text, box.width / (size * font.letter * SAFETY));
    if (rows !== null && rows * size * LINE_HEIGHT <= box.height) return size;
  }
  return smallest;
}
