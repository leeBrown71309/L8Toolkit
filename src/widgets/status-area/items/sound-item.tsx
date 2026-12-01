import {
  Check,
  Microphone,
  MicrophoneSlash,
  SpeakerHigh,
  SpeakerLow,
  SpeakerNone,
  SpeakerX,
  type Icon,
} from "@phosphor-icons/react";

import { useI18n, type Translate } from "../../../i18n/i18n-context";
import { backend } from "../../../shared/backend";
import type { AppAudio, AudioDevice, AudioEndpoint, AudioFlow, SoundSnapshot } from "../../../shared/types";
import { useShellIcon } from "../../../shared/use-shell-icon";
import { LevelSlider } from "../level-slider";
import { Disclosure, PanelLink } from "../status-controls";
import { runAction, useMixer, usePanelOpen } from "../use-status-area";
import { formatPercent } from "./battery-item";

/** Below this, the speaker shows one wave instead of two. */
const LOW_VOLUME = 0.34;

export function speakerIcon(endpoint: AudioEndpoint | null): Icon {
  if (!endpoint || endpoint.muted) return SpeakerX;
  if (endpoint.volume <= 0) return SpeakerNone;
  return endpoint.volume < LOW_VOLUME ? SpeakerLow : SpeakerHigh;
}

function deviceName(devices: AudioDevice[], endpoint: AudioEndpoint | null): string | null {
  if (!endpoint) return null;
  return devices.find((device) => device.id === endpoint.deviceId)?.name ?? null;
}

function setVolume(flow: AudioFlow, volume: number) {
  runAction(backend.statusAreaSetVolume(flow, volume), "change the volume");
}

function setMute(flow: AudioFlow, muted: boolean) {
  runAction(backend.statusAreaSetMute(flow, muted), "mute the sound");
}

/** "46 %", "Muted" or "No output". */
export function describeOutput(t: Translate, locale: string, sound: SoundSnapshot): string {
  if (!sound.output) return t("status.sound.noOutput");
  if (sound.output.muted) return t("status.sound.muted");
  return formatPercent(locale, Math.round(sound.output.volume * 100));
}

export function SoundPill({ sound }: { sound: SoundSnapshot }) {
  const Speaker = speakerIcon(sound.output);
  return <Speaker size={16} weight="fill" aria-hidden="true" />;
}

/** Under this level, the gauge's fill does not reach its icon (at its left end): the icon stays light. */
const GAUGE_ICON_LEVEL = 0.18;
/** Over this level, the fill reaches the value (at its right end). */
const GAUGE_VALUE_LEVEL = 0.8;

/**
 * Under the speaker: a compact gauge filling from the left, the speaker at
 * its start and the level at its end. The wheel, a click or a drag on it
 * sets the volume; the device is named below.
 */
export function SoundSummary({ sound }: { sound: SoundSnapshot }) {
  const { t, locale } = useI18n();
  const output = sound.output;
  if (!output) {
    return <span className="status-summary__line">{t("status.sound.noOutput")}</span>;
  }
  const name = deviceName(sound.outputs, output);
  const Speaker = speakerIcon(output);
  return (
    <div className="volume-hud">
      <LevelSlider
        variant="gauge"
        label={t("status.sound.volume")}
        value={output.volume}
        muted={output.muted}
        onChange={(volume) => setVolume("output", volume)}
      >
        <Speaker
          size={15}
          weight="fill"
          className="volume-hud__icon"
          data-covered={output.volume >= GAUGE_ICON_LEVEL && !output.muted ? true : undefined}
        />
        <span
          className="volume-hud__value"
          data-covered={output.volume >= GAUGE_VALUE_LEVEL && !output.muted ? true : undefined}
        >
          {describeOutput(t, locale, sound)}
        </span>
      </LevelSlider>
      {name && <span className="volume-hud__device">{name}</span>}
    </div>
  );
}

interface LevelRowProps {
  flow: AudioFlow;
  endpoint: AudioEndpoint;
}

/** Mute button, slider and value of the default output (or microphone). */
function LevelRow({ flow, endpoint }: LevelRowProps) {
  const { t, locale } = useI18n();
  const output = flow === "output";
  const Glyph = output ? speakerIcon(endpoint) : endpoint.muted ? MicrophoneSlash : Microphone;
  const muteLabel = endpoint.muted
    ? t(output ? "status.sound.unmute" : "status.sound.unmuteMicrophone")
    : t(output ? "status.sound.mute" : "status.sound.muteMicrophone");
  return (
    <div className="level-row">
      <button
        type="button"
        className="status-icon-button level-row__mute"
        data-muted={endpoint.muted || undefined}
        aria-label={muteLabel}
        aria-pressed={endpoint.muted}
        onClick={() => setMute(flow, !endpoint.muted)}
      >
        <Glyph size={17} weight={endpoint.muted ? "regular" : "fill"} />
      </button>
      <LevelSlider
        label={t(output ? "status.sound.volume" : "status.sound.microphoneLevel")}
        value={endpoint.volume}
        muted={endpoint.muted}
        onChange={(volume) => setVolume(flow, volume)}
      />
      <span className="level-row__value">{formatPercent(locale, Math.round(endpoint.volume * 100))}</span>
    </div>
  );
}

/** The devices of one direction; the default one is checked, a click makes another the default. */
interface DeviceListProps {
  /** Remembers whether the list was left open. */
  id: string;
  devices: AudioDevice[];
  current: string | null;
  label: string;
}

/** The current device, unfolding into the others (folded: the panel stays short). */
function DeviceList({ id, devices, current, label }: DeviceListProps) {
  if (devices.length < 2) return null;
  const currentName = devices.find((device) => device.id === current)?.name ?? label;
  return (
    <Disclosure id={id} label={<span className="device-current">{currentName}</span>}>
      <DeviceChoices devices={devices} current={current} label={label} />
    </Disclosure>
  );
}

function DeviceChoices({ devices, current, label }: { devices: AudioDevice[]; current: string | null; label: string }) {
  return (
    <div className="device-list" role="radiogroup" aria-label={label}>
      {devices.map((device) => {
        const chosen = device.id === current;
        return (
          <button
            key={device.id}
            type="button"
            role="radio"
            aria-checked={chosen}
            className="device-list__item"
            onClick={() => {
              if (!chosen) runAction(backend.statusAreaSetDefaultDevice(device.id), "change the sound device");
            }}
          >
            <span className="device-list__name">{device.name}</span>
            {chosen && <Check size={13} weight="bold" className="device-list__check" />}
          </button>
        );
      })}
    </div>
  );
}

function MixerRow({ entry }: { entry: AppAudio }) {
  const { t, locale } = useI18n();
  const icon = useShellIcon(entry.executable);
  const name = entry.system ? t("status.sound.systemSounds") : entry.name;
  return (
    <div className="mixer-row" data-playing={entry.playing || undefined}>
      <button
        type="button"
        className="mixer-row__identity"
        aria-label={entry.muted ? t("status.sound.unmuteApp", { name }) : t("status.sound.muteApp", { name })}
        aria-pressed={entry.muted}
        data-muted={entry.muted || undefined}
        onClick={() => runAction(backend.statusAreaSetAppMute(entry.id, !entry.muted), "mute the app")}
      >
        {icon ? (
          <img src={icon} alt="" width={18} height={18} />
        ) : (
          <SpeakerHigh size={16} weight="fill" className="mixer-row__placeholder" />
        )}
        {entry.muted && <SpeakerX size={10} weight="bold" className="mixer-row__muted-badge" />}
      </button>
      <div className="mixer-row__main">
        <span className="mixer-row__name">
          <span className="mixer-row__label">{name}</span>
          <span className="mixer-row__value">{formatPercent(locale, Math.round(entry.volume * 100))}</span>
        </span>
        <LevelSlider
          label={t("status.sound.appVolume", { name })}
          value={entry.volume}
          muted={entry.muted}
          onChange={(volume) => runAction(backend.statusAreaSetAppVolume(entry.id, volume), "change the app's volume")}
        />
      </div>
    </div>
  );
}

export function SoundPanel({ sound }: { sound: SoundSnapshot }) {
  const { t } = useI18n();
  const open = usePanelOpen();
  const apps = useMixer(open);

  return (
    <div className="status-panel__body">
      <section className="status-section">
        <h3 className="status-section__title">{t("status.sound.output")}</h3>
        {sound.output ? (
          <LevelRow flow="output" endpoint={sound.output} />
        ) : (
          <p className="status-note">{t("status.sound.noOutput")}</p>
        )}
        <DeviceList
          id="sound.outputs"
          devices={sound.outputs}
          current={sound.output?.deviceId ?? null}
          label={t("status.sound.output")}
        />
      </section>

      {sound.input && (
        <section className="status-section">
          <h3 className="status-section__title">{t("status.sound.input")}</h3>
          <LevelRow flow="input" endpoint={sound.input} />
          <DeviceList id="sound.inputs" devices={sound.inputs} current={sound.input.deviceId} label={t("status.sound.input")} />
        </section>
      )}

      {apps.length > 0 && (
        <section className="status-section">
          <Disclosure
            id="sound.mixer"
            label={<span className="status-section__title">{t("status.sound.mixer")}</span>}
            aside={apps.length}
          >
            <div className="mixer">
              {apps.map((entry) => (
                <MixerRow key={entry.id} entry={entry} />
              ))}
            </div>
          </Disclosure>
        </section>
      )}

      <PanelLink page="sound" label={t("status.sound.settings")} />
    </div>
  );
}
