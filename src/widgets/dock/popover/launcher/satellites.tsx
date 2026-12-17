import {
  ArrowClockwise,
  DeviceMobile,
  DownloadSimple,
  FileText,
  GearSix,
  Image,
  LockSimple,
  Moon,
  Pause,
  Play,
  Power,
  SignOut,
  SkipForward,
  type Icon,
} from "@phosphor-icons/react";
import type { CSSProperties, ReactNode } from "react";

import type { MessageKey } from "../../../../i18n/messages/en";
import { useI18n } from "../../../../i18n/i18n-context";
import { backend } from "../../../../shared/backend";
import type { NowPlaying, StartAction } from "../../../../shared/types";
import { failed, initials, runAction } from "./launcher-actions";
import { useTilt } from "./use-tilt";

/**
 * Wraps a satellite: its place in the entrance (`order`) and its own slow
 * drift, so the bubbles never bob in step.
 */
interface FloatingProps {
  order: number;
  className?: string;
  children: ReactNode;
}

export function Floating({ order, className = "", children }: FloatingProps) {
  const style = { "--order": order } as CSSProperties;
  return (
    <div className={`launcher-float ${className}`} style={style}>
      {children}
    </div>
  );
}

export const QUICK_ACCESS: { action: StartAction; labelKey: MessageKey; icon: Icon }[] = [
  { action: "settings", labelKey: "launcher.settings", icon: GearSix },
  { action: "documents", labelKey: "launcher.documents", icon: FileText },
  { action: "pictures", labelKey: "launcher.pictures", icon: Image },
  { action: "downloads", labelKey: "launcher.downloads", icon: DownloadSimple },
];

/** Settings and the user's folders: small glass orbs beside the panel. */
export function QuickAccess({ firstOrder }: { firstOrder: number }) {
  const { t } = useI18n();
  return (
    <nav className="launcher-quick" aria-label={t("launcher.quick")}>
      {QUICK_ACCESS.map(({ action, labelKey, icon: Glyph }, index) => (
        <Floating key={action} order={firstOrder + index}>
          <button type="button" className="launcher-orb" aria-label={t(labelKey)} onClick={() => runAction(action)}>
            <Glyph size={20} weight="duotone" />
            <span className="launcher-orb__label" aria-hidden="true">
              {t(labelKey)}
            </span>
          </button>
        </Floating>
      ))}
    </nav>
  );
}

/** The user's initials in an orb; opens their account settings. */
export function AvatarOrb({ name }: { name: string | null }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className="launcher-orb launcher-orb--avatar"
      aria-label={t("launcher.account")}
      title={name ?? t("launcher.account")}
      onClick={() => runAction("account")}
    >
      {initials(name)}
    </button>
  );
}

/** What is playing, as its own floating card: artwork first. */
export function NowPlayingCard({ media }: { media: NowPlaying }) {
  const { t } = useI18n();
  const ref = useTilt<HTMLElement>(5);
  const command = (type: "togglePlayPause" | "next") => {
    backend.mediaCommand({ type }).catch(failed("control the player"));
  };
  return (
    <section ref={ref} className="launcher-satellite launcher-media" aria-label={t("launcher.nowPlaying")}>
      <span className="launcher-activity__glare" aria-hidden="true" />
      {media.artwork ? (
        <img className="launcher-media__cover" src={media.artwork} alt="" draggable={false} />
      ) : (
        <span className="launcher-media__cover" aria-hidden="true" />
      )}
      <span className="launcher-media__text">
        <span className="launcher-media__title">{media.title}</span>
        <span className="launcher-media__artist">{media.artist || media.sourceName}</span>
      </span>
      <span className="launcher-media__controls">
        <button
          type="button"
          className="launcher-round"
          aria-label={t("launcher.playPause")}
          disabled={!media.canToggle}
          onClick={() => command("togglePlayPause")}
        >
          {media.playing ? <Pause size={14} weight="fill" /> : <Play size={14} weight="fill" />}
        </button>
        <button
          type="button"
          className="launcher-round"
          aria-label={t("launcher.next")}
          disabled={!media.canNext}
          onClick={() => command("next")}
        >
          <SkipForward size={14} weight="fill" />
        </button>
      </span>
    </section>
  );
}

/** Phone Link, as a card of its own (a setting). */
export function PhoneCard() {
  const { t } = useI18n();
  const ref = useTilt<HTMLButtonElement>(5);
  return (
    <button ref={ref} type="button" className="launcher-satellite launcher-phone" onClick={() => runAction("phone")}>
      <span className="launcher-activity__glare" aria-hidden="true" />
      <span className="launcher-phone__device" aria-hidden="true">
        <DeviceMobile size={22} weight="duotone" />
      </span>
      <span className="launcher-phone__title">{t("launcher.phone")}</span>
      <span className="launcher-phone__text">{t("launcher.phone.text")}</span>
      <span className="launcher-phone__open">{t("launcher.phone.open")}</span>
    </button>
  );
}

const POWER_ACTIONS: { action: StartAction; labelKey: MessageKey; icon: Icon }[] = [
  { action: "lock", labelKey: "launcher.lock", icon: LockSimple },
  { action: "sleep", labelKey: "dockStart.sleep", icon: Moon },
  { action: "signOut", labelKey: "dockStart.signOut", icon: SignOut },
  { action: "restart", labelKey: "dockStart.restart", icon: ArrowClockwise },
  { action: "shutDown", labelKey: "dockStart.shutDown", icon: Power },
];

interface PowerOrbProps {
  open: boolean;
  onToggle: () => void;
}

/** Lock, sleep, sign out, restart, shut down. */
export function PowerMenu() {
  const { t } = useI18n();
  return (
    <div className="launcher-power__menu" role="menu" aria-label={t("launcher.power")}>
      {POWER_ACTIONS.map(({ action, labelKey, icon: Glyph }) => (
        <button
          key={action}
          type="button"
          role="menuitem"
          className="launcher-power__item"
          onClick={() => runAction(action)}
        >
          <Glyph size={16} />
          {t(labelKey)}
        </button>
      ))}
    </div>
  );
}

/** The power orb, and its choices rising above it when open. */
export function PowerOrb({ open, onToggle }: PowerOrbProps) {
  const { t } = useI18n();
  return (
    <div className="launcher-power">
      {open && <PowerMenu />}
      <button
        type="button"
        className="launcher-orb launcher-orb--power"
        aria-label={t("launcher.power")}
        aria-expanded={open}
        onClick={onToggle}
      >
        <Power size={20} weight="bold" />
      </button>
    </div>
  );
}
