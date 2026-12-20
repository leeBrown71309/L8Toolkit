import {
  Airplane,
  Bell,
  BellSlash,
  Broadcast,
  Keyboard,
  Monitor,
  Moon,
  MoonStars,
  Shield,
  ShieldCheck,
  Sun,
  type Icon,
} from "@phosphor-icons/react";

import { useI18n, type Translate } from "../../../i18n/i18n-context";
import type { MessageKey } from "../../../i18n/messages/en";
import { backend } from "../../../shared/backend";
import type { KeyboardLayout, ProjectionMode, QuickSettings, SystemPage } from "../../../shared/types";
import { formatPercent } from "./battery-item";
import { LevelSlider } from "../level-slider";
import { PanelLink, StatusSwitch } from "../status-controls";
import { runAction } from "../use-status-area";

/** The optional items that are a plain on/off switch. */
export type SwitchItem = "nightLight" | "airplane" | "doNotDisturb" | "hotspot";

/** The night light's warmth range (matches the Rust settings). */
const MIN_WARMTH = 10;
const MAX_WARMTH = 100;

interface SwitchKind {
  /** Which part of the quick settings holds its state. */
  read: (quick: QuickSettings) => boolean | null;
  write: (on: boolean) => Promise<void>;
  icons: { on: Icon; off: Icon };
  /** The item's name: the panel's top bar shows it. */
  title: MessageKey;
  /** What the switch does, worded apart from the title so it is not said twice. */
  switchLabel: MessageKey;
  /** A line under the switch, only when it tells something the label does not. */
  hint?: MessageKey;
  /** The matching page of Windows' settings, when there is one. */
  settings?: { page: SystemPage; label: MessageKey };
  /** Why it is being switched, for the log when it fails. */
  action: string;
}

const SWITCHES: Record<SwitchItem, SwitchKind> = {
  nightLight: {
    read: (quick) => quick.nightLight,
    write: (on) => backend.statusAreaSetNightLight(on),
    icons: { on: MoonStars, off: Moon },
    title: "status.nightLight.title",
    switchLabel: "status.nightLight.switch",
    hint: "status.nightLight.hint",
    action: "switch night light",
  },
  airplane: {
    read: (quick) => quick.airplaneMode,
    write: (on) => backend.statusAreaSetAirplaneMode(on),
    icons: { on: Airplane, off: Airplane },
    title: "status.airplane.title",
    switchLabel: "status.airplane.switch",
    settings: { page: "airplaneMode", label: "status.airplane.settings" },
    action: "switch airplane mode",
  },
  doNotDisturb: {
    read: (quick) => quick.doNotDisturb,
    write: (on) => backend.statusAreaSetDoNotDisturb(on),
    icons: { on: BellSlash, off: Bell },
    title: "status.doNotDisturb.title",
    switchLabel: "status.doNotDisturb.switch",
    hint: "status.doNotDisturb.hint",
    settings: { page: "notifications", label: "status.doNotDisturb.settings" },
    action: "switch do not disturb",
  },
  hotspot: {
    read: (quick) => quick.hotspot,
    write: (on) => backend.statusAreaSetHotspot(on),
    icons: { on: Broadcast, off: Broadcast },
    title: "status.hotspot.title",
    switchLabel: "status.hotspot.switch",
    hint: "status.hotspot.hint",
    settings: { page: "hotspot", label: "status.hotspot.settings" },
    action: "switch the mobile hotspot",
  },
};

/** The state of a switch item; null when this PC does not have it. */
export function switchState(item: SwitchItem, quick: QuickSettings): boolean | null {
  return SWITCHES[item].read(quick);
}

export function switchTitle(t: Translate, item: SwitchItem): string {
  return t(SWITCHES[item].title);
}

export function describeSwitch(t: Translate, on: boolean): string {
  return on ? t("status.quick.on") : t("status.quick.off");
}

export function SwitchPill({ item, on }: { item: SwitchItem; on: boolean }) {
  const Glyph = on ? SWITCHES[item].icons.on : SWITCHES[item].icons.off;
  return <Glyph size={16} weight={on ? "fill" : "bold"} aria-hidden="true" />;
}

export function SwitchSummary({ item, on }: { item: SwitchItem; on: boolean }) {
  const { t } = useI18n();
  return (
    <span className="status-summary__line">
      <strong>{t(SWITCHES[item].title)}</strong>
      <span className="status-summary__dot" aria-hidden="true" />
      <span>{describeSwitch(t, on)}</span>
    </span>
  );
}

/** How warm the night light is, while it is on. */
function WarmthRow({ warmth }: { warmth: number }) {
  const { t, locale } = useI18n();
  const setWarmth = (level: number) => {
    const next = Math.round(Math.min(MAX_WARMTH, Math.max(MIN_WARMTH, level * MAX_WARMTH)));
    runAction(backend.statusAreaSetNightLightWarmth(next), "change the night light's warmth");
  };
  return (
    <div className="level-row">
      <span className="status-icon-button level-row__mute" aria-hidden="true">
        <Sun size={17} weight="fill" />
      </span>
      <LevelSlider label={t("status.nightLight.warmth")} value={warmth / MAX_WARMTH} onChange={setWarmth} />
      <span className="level-row__value">{formatPercent(locale, warmth)}</span>
    </div>
  );
}

export function SwitchPanel({ item, quick, on }: { item: SwitchItem; quick: QuickSettings; on: boolean }) {
  const { t } = useI18n();
  const kind = SWITCHES[item];
  return (
    <div className="status-panel__body">
      <div className="status-switch-row">
        <span className="status-switch-row__label">{t(kind.switchLabel)}</span>
        <StatusSwitch
          label={t(kind.switchLabel)}
          checked={on}
          onChange={(next) => runAction(kind.write(next), kind.action)}
        />
      </div>
      {item === "nightLight" && on && <WarmthRow warmth={quick.nightLightWarmth} />}
      {kind.hint && <p className="status-muted">{t(kind.hint)}</p>}
      {kind.settings && <PanelLink page={kind.settings.page} label={t(kind.settings.label)} />}
    </div>
  );
}
// ---- Keyboard layout -------------------------------------------------------

/** "FR", or a keyboard glyph while Windows gives no code. */
export function KeyboardPill({ keyboard }: { keyboard: KeyboardLayout }) {
  if (!keyboard.code) return <Keyboard size={16} weight="bold" aria-hidden="true" />;
  return <span className="status-item__text">{keyboard.code}</span>;
}

export function KeyboardSummary({ keyboard }: { keyboard: KeyboardLayout }) {
  const { t } = useI18n();
  return (
    <span className="status-summary__line">
      <strong>{t("status.keyboard.title")}</strong>
      <span className="status-summary__dot" aria-hidden="true" />
      <span className="status-summary__ellipsis">{keyboard.name || keyboard.code}</span>
    </span>
  );
}

export function KeyboardPanel({ keyboard }: { keyboard: KeyboardLayout }) {
  const { t } = useI18n();
  const canSwitch = keyboard.count > 1;
  return (
    <div className="status-panel__body">
      <div className="bluetooth-list">
        <div className="bluetooth-row" data-connected>
          <span className="bluetooth-row__icon">
            <Keyboard size={16} weight="fill" />
          </span>
          <span className="bluetooth-row__text">
            <span className="bluetooth-row__name">{keyboard.name || keyboard.code}</span>
            <span className="bluetooth-row__state">{t("status.keyboard.current")}</span>
          </span>
        </div>
      </div>
      {canSwitch ? (
        <button
          type="button"
          className="status-text-button"
          onClick={() => runAction(backend.statusAreaNextKeyboardLayout(), "switch the keyboard layout")}
        >
          {t("status.keyboard.next")}
        </button>
      ) : (
        <p className="status-muted">{t("status.keyboard.single")}</p>
      )}
      <PanelLink page="language" label={t("status.keyboard.settings")} />
    </div>
  );
}

// ---- Screen projection (Win+P) ---------------------------------------------

const PROJECTION_MODES: { mode: ProjectionMode; label: MessageKey }[] = [
  { mode: "pcScreenOnly", label: "status.project.pcOnly" },
  { mode: "duplicate", label: "status.project.duplicate" },
  { mode: "extend", label: "status.project.extend" },
  { mode: "secondScreenOnly", label: "status.project.secondOnly" },
];

export function ProjectPill() {
  return <Monitor size={16} weight="bold" aria-hidden="true" />;
}

export function ProjectSummary() {
  const { t } = useI18n();
  return (
    <span className="status-summary__line">
      <strong>{t("status.project.title")}</strong>
      <span className="status-summary__dot" aria-hidden="true" />
      <span>{t("status.project.hint")}</span>
    </span>
  );
}

export function ProjectPanel({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  return (
    <div className="status-panel__body">
      <section className="status-section">
        <h3 className="status-section__title">{t("status.project.mode")}</h3>
        <div className="bluetooth-list">
          {PROJECTION_MODES.map(({ mode, label }) => (
            <button
              key={mode}
              type="button"
              className="bluetooth-row"
              onClick={() => {
                runAction(backend.statusAreaProjectScreen(mode), "change the screen mode");
                onDone();
              }}
            >
              <span className="bluetooth-row__icon">
                <Monitor size={16} />
              </span>
              <span className="bluetooth-row__text">
                <span className="bluetooth-row__name">{t(label)}</span>
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

// ---- VPN -------------------------------------------------------------------

export function describeVpn(t: Translate, quick: QuickSettings): string {
  if (quick.vpn.length === 0) return t("status.vpn.off");
  if (quick.vpn.length === 1) return quick.vpn[0]?.name ?? t("status.vpn.on");
  return t("status.vpn.connectedCount", { count: quick.vpn.length });
}

export function VpnPill({ quick }: { quick: QuickSettings }) {
  const Glyph = quick.vpn.length > 0 ? ShieldCheck : Shield;
  return <Glyph size={16} weight={quick.vpn.length > 0 ? "fill" : "bold"} aria-hidden="true" />;
}

export function VpnSummary({ quick }: { quick: QuickSettings }) {
  const { t } = useI18n();
  return (
    <span className="status-summary__line">
      <strong>{t("status.vpn.title")}</strong>
      <span className="status-summary__dot" aria-hidden="true" />
      <span className="status-summary__ellipsis">{describeVpn(t, quick)}</span>
    </span>
  );
}

export function VpnPanel({ quick }: { quick: QuickSettings }) {
  const { t } = useI18n();
  return (
    <div className="status-panel__body">
      <section className="status-section">
        <h3 className="status-section__title">{t("status.vpn.connections")}</h3>
        {quick.vpn.length === 0 ? (
          <p className="status-muted">{t("status.vpn.none")}</p>
        ) : (
          <div className="bluetooth-list">
            {quick.vpn.map((connection) => (
              <div key={connection.name} className="bluetooth-row" data-connected>
                <span className="bluetooth-row__icon">
                  <ShieldCheck size={16} weight="fill" />
                </span>
                <span className="bluetooth-row__text">
                  <span className="bluetooth-row__name">{connection.name}</span>
                  <span className="bluetooth-row__state">{t("status.vpn.connected")}</span>
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
      <PanelLink page="vpn" label={t("status.vpn.settings")} />
    </div>
  );
}
