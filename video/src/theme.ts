import { loadFont } from "@remotion/google-fonts/Geist";
import { loadFont as loadMono } from "@remotion/google-fonts/GeistMono";

/** The app's own typeface (see `--font-sans` in the app's tokens). */
export const { fontFamily: FONT_FAMILY } = loadFont("normal", {
  weights: ["400", "500", "600", "700", "800"],
  subsets: ["latin"],
});

export const { fontFamily: MONO_FAMILY } = loadMono("normal", { weights: ["400", "500"], subsets: ["latin"] });

export const FPS = 30;
export const VIDEO_WIDTH = 1920;
export const VIDEO_HEIGHT = 1080;

export const COLORS = {
  /** Text on the light wallpaper of the clips. */
  ink: "#121216",
  inkSoft: "rgba(18, 18, 22, 0.62)",
  /** The night behind the titles. */
  night: "#0a0a0d",
  text: "#f5f5f7",
  textSoft: "rgba(245, 245, 247, 0.62)",
  /** The default accent of L8 Toolkit (Amber), and a deeper one that reads on the light wallpaper. */
  accent: "#f0965a",
  accentDeep: "#b4541c",
};
