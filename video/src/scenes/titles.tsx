import { AbsoluteFill, Img, staticFile, useCurrentFrame } from "remotion";
import { Night } from "../components/backdrops";
import { Caption } from "../components/caption";
import { Cue } from "../components/cue";
import { glide, pop, snap } from "../components/motion";
import { COLORS, FONT_FAMILY, MONO_FAMILY } from "../theme";

const REPOSITORY = "github.com/leeBrown71309/L8Toolkit";

/** The app's icon and name, popping in. */
const Wordmark: React.FC<{ at: number; size: number }> = ({ at, size }) => {
  const frame = useCurrentFrame();
  const icon = pop(frame, at);
  const name = snap(frame, at + 8);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: size * 0.32 }}>
      <Img
        src={staticFile("app-icon.png")}
        style={{
          width: size,
          height: size,
          borderRadius: size * 0.22,
          transform: `scale(${icon}) rotate(${(1 - icon) * -14}deg)`,
          boxShadow: "0 24px 70px rgba(240, 150, 90, 0.35)",
        }}
      />
      <div
        style={{
          fontFamily: FONT_FAMILY,
          fontSize: size * 0.82,
          fontWeight: 800,
          letterSpacing: "-0.05em",
          color: COLORS.text,
          opacity: name,
          transform: `translateX(${(1 - name) * -40}px)`,
          filter: `blur(${(1 - name) * 14}px)`,
        }}
      >
        L8 Toolkit
      </div>
    </div>
  );
};

/** The riser: the name, what it is, then a rush into the first beat. */
export const IntroScene: React.FC<{ duration: number }> = ({ duration }) => {
  const frame = useCurrentFrame();
  const rush = glide(frame, duration - 22, duration);
  return (
    <AbsoluteFill>
      <Night />
      <AbsoluteFill
        style={{
          alignItems: "center",
          justifyContent: "center",
          gap: 34,
          transform: `scale(${1 + rush * 0.9})`,
          opacity: 1 - rush,
          filter: `blur(${rush * 18}px)`,
        }}
      >
        <Wordmark at={6} size={150} />
        <Caption
          lines={["A notch, a dock and widgets for Windows."]}
          at={46}
          tone="light"
          size={54}
          align="center"
          style={{ position: "relative", color: COLORS.textSoft }}
        />
      </AbsoluteFill>
      <Cue at={duration - 24} sound="whoosh" />
    </AbsoluteFill>
  );
};

/** Half a bar on the night before a part starts on a hit. */
export const TitleCard: React.FC<{ small: string; big: string }> = ({ small, big }) => (
  <AbsoluteFill>
    <Night />
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      <Caption lines={[small]} at={0} tone="light" size={64} align="center" style={{ position: "relative" }} />
      <Caption lines={[big]} at={7} tone="light" size={190} align="center" style={{ position: "relative" }} />
    </AbsoluteFill>
  </AbsoluteFill>
);

/** The last hit: the name, the promise and where to get it, then the music rings out. */
export const OutroScene: React.FC<{ duration: number }> = ({ duration }) => {
  const frame = useCurrentFrame();
  const link = snap(frame, 30);
  return (
    <AbsoluteFill>
      <Night />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", gap: 40 }}>
        <Wordmark at={0} size={170} />
        <Caption
          lines={["Free and open source, for Windows."]}
          at={18}
          tone="light"
          size={56}
          align="center"
          style={{ position: "relative", color: COLORS.textSoft }}
        />
        <div
          style={{
            marginTop: 16,
            padding: "18px 34px",
            borderRadius: 999,
            background: "rgba(255, 255, 255, 0.07)",
            boxShadow: "inset 0 0 0 1px rgba(255, 255, 255, 0.12)",
            fontFamily: MONO_FAMILY,
            fontSize: 38,
            color: COLORS.text,
            opacity: link,
            transform: `translateY(${(1 - link) * 24}px)`,
          }}
        >
          {REPOSITORY}
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={{ background: "#000", opacity: glide(frame, duration - 36, duration) }} />
    </AbsoluteFill>
  );
};
