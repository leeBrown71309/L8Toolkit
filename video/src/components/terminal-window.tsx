import { FONT_FAMILY, MONO_FAMILY } from "../theme";

export const TERMINAL_WIDTH = 960;
export const TERMINAL_HEIGHT = 576;
const TITLE_HEIGHT = 44;
const CAPTION_BUTTON_WIDTH = 50;

/** Where the minimise button sits, from the window's top left corner. */
export const MINIMISE_BUTTON = { x: TERMINAL_WIDTH - 2.5 * CAPTION_BUTTON_WIDTH, y: TITLE_HEIGHT / 2 };

type Line = readonly (readonly [text: string, color: string])[];

const PROMPT = "#7cc7ff";
const MUTED = "#8b8b93";
const TEXT = "#e6e6ea";
const GREEN = "#7ddc8a";
const AMBER = "#f0b45a";

/** A made-up session: the app's own development server starting. */
const LINES: readonly Line[] = [
  [["PS C:\\dev\\l8-toolkit> ", PROMPT], ["bun run app:dev", TEXT]],
  [["$ tauri dev --config src-tauri/tauri.dev.conf.json", MUTED]],
  [["     Running ", GREEN], ["BeforeDevCommand (`bun run dev`)", TEXT]],
  [["  VITE ", GREEN], ["v7  ready in ", TEXT], ["412 ms", AMBER]],
  [["  ➜  Local:   ", TEXT], ["http://localhost:1420/", PROMPT]],
  [["   Compiling ", GREEN], ["l8-tools-kits v0.3.0", TEXT]],
  [["    Finished ", GREEN], ["`dev` profile in 6.42s", TEXT]],
  [["     Running ", GREEN], ["`target\\debug\\l8-tools-kits.exe`", TEXT]],
  [["  notch ready · dock ready · widgets ready", MUTED]],
];

const CaptionButton: React.FC<{ glyph: "minimise" | "maximise" | "close" }> = ({ glyph }) => (
  <div style={{ width: CAPTION_BUTTON_WIDTH, height: TITLE_HEIGHT, display: "grid", placeItems: "center" }}>
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="#d8d8dc" strokeWidth="1.1">
      {glyph === "minimise" && <path d="M1 6h10" />}
      {glyph === "maximise" && <rect x="1.5" y="1.5" width="9" height="9" rx="1" />}
      {glyph === "close" && <path d="M1.5 1.5l9 9M10.5 1.5l-9 9" />}
    </svg>
  </div>
);

/** A terminal window, the one the genie scene minimises. */
export const TerminalWindow: React.FC = () => (
  <div
    style={{
      width: TERMINAL_WIDTH,
      height: TERMINAL_HEIGHT,
      borderRadius: 12,
      overflow: "hidden",
      background: "#0c0c0e",
      boxShadow: "inset 0 0 0 1px rgba(255, 255, 255, 0.09)",
      display: "flex",
      flexDirection: "column",
    }}
  >
    <div style={{ height: TITLE_HEIGHT, display: "flex", alignItems: "flex-end", background: "#1b1b1f" }}>
      <div
        style={{
          marginLeft: 10,
          height: 36,
          padding: "0 18px",
          display: "flex",
          alignItems: "center",
          gap: 10,
          borderRadius: "8px 8px 0 0",
          background: "#0c0c0e",
          fontFamily: FONT_FAMILY,
          fontSize: 14,
          color: TEXT,
        }}
      >
        <span style={{ fontFamily: MONO_FAMILY, color: PROMPT }}>&gt;_</span>
        bun run app:dev
      </div>
      <div style={{ flex: 1 }} />
      <div style={{ display: "flex", alignSelf: "flex-start" }}>
        <CaptionButton glyph="minimise" />
        <CaptionButton glyph="maximise" />
        <CaptionButton glyph="close" />
      </div>
    </div>
    <div style={{ padding: "22px 26px", fontFamily: MONO_FAMILY, fontSize: 19, lineHeight: 1.75 }}>
      {LINES.map((line, index) => (
        <div key={index} style={{ whiteSpace: "pre" }}>
          {line.map(([text, color], part) => (
            <span key={part} style={{ color }}>
              {text}
            </span>
          ))}
        </div>
      ))}
      <div style={{ whiteSpace: "pre", color: PROMPT }}>
        {"PS C:\\dev\\l8-toolkit> "}
        <span style={{ display: "inline-block", width: 11, height: 21, background: TEXT, verticalAlign: "-4px" }} />
      </div>
    </div>
  </div>
);
