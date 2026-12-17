import { ImageSquare, X } from "@phosphor-icons/react";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";

import { useI18n } from "../../i18n/i18n-context";
import { describeError, isTauriRuntime } from "../../shared/backend";
import type { DockSettings, StartLayout } from "../../shared/types";
import { Segmented, SettingRow, SettingsGroup, Slider, Toggle } from "../components/controls";
import { useStartImage } from "../../widgets/dock/popover/launcher/dashboard/start-image";
import { StartPicture } from "../../widgets/dock/popover/launcher/dashboard/start-picture";
import type { SettingsController } from "../use-settings-controller";

import "./start-panel-group.css";

/** What a web page draws with its transparency, and photos. */
const IMAGE_EXTENSIONS = ["png", "webp", "gif", "jpg", "jpeg"];

const LAYOUTS: StartLayout[] = ["dashboard", "floating"];

/** Each layout in miniature: where its pieces stand, nothing more. */
function LayoutSketch({ layout }: { layout: StartLayout }) {
  if (layout === "dashboard") {
    return (
      <svg viewBox="0 0 160 96" aria-hidden="true">
        <rect x="14" y="10" width="118" height="10" rx="5" />
        <rect x="14" y="25" width="118" height="48" rx="8" />
        <g className="start-layout__inner">
          <rect x="19" y="30" width="33" height="38" rx="4" />
          <rect x="56" y="30" width="34" height="24" rx="4" />
          <rect x="56" y="58" width="34" height="10" rx="4" />
          <rect x="94" y="30" width="33" height="16" rx="4" />
          <rect x="94" y="50" width="33" height="18" rx="4" />
        </g>
        <rect x="137" y="32" width="9" height="34" rx="4.500" />
        <rect x="38" y="78" width="70" height="9" rx="4.500" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 160 96" aria-hidden="true">
      <circle cx="24" cy="15" r="5" />
      <rect x="36" y="10" width="80" height="10" rx="5" />
      <rect x="36" y="26" width="80" height="60" rx="8" />
      <g className="start-layout__inner">
        <rect x="41" y="32" width="70" height="8" rx="3" />
        <rect x="41" y="45" width="21" height="16" rx="4" />
        <rect x="65.500" y="45" width="21" height="16" rx="4" />
        <rect x="90" y="45" width="21" height="16" rx="4" />
        <rect x="41" y="66" width="70" height="14" rx="4" />
      </g>
      <circle cx="24" cy="36" r="5" />
      <circle cx="24" cy="50" r="5" />
      <circle cx="24" cy="64" r="5" />
      <rect x="122" y="28" width="24" height="32" rx="6" />
      <circle cx="141" cy="80" r="5" />
    </svg>
  );
}

/** Percent: as small, and as large, as Rust lets it be (settings.rs). */
const SCALE_MIN = 50;
const SCALE_MAX = 200;
const SCALE_STEP = 5;

interface ImageSizeRowProps {
  path: string;
  scale: number;
  disabled: boolean;
  onChange: (scale: number) => void;
}

/** The picture's size, judged on a small panel: the real one closes when Settings is in front. */
function ImageSizeRow({ path, scale, disabled, onChange }: ImageSizeRowProps) {
  const { t } = useI18n();
  const image = useStartImage(path);
  const [shown, setShown] = useState(scale);
  useEffect(() => setShown(scale), [scale]);
  return (
    <SettingRow
      label={t("dockSettings.startImage.size")}
      description={t("dockSettings.startImage.size.description")}
      disabled={disabled}
      control={
        <Slider
          label={t("dockSettings.startImage.size")}
          value={shown}
          min={SCALE_MIN}
          max={SCALE_MAX}
          step={SCALE_STEP}
          unit="%"
          disabled={disabled}
          onSlide={setShown}
          onChange={onChange}
        />
      }
    >
      {image.state === "failed" && <p className="setting-row__error">{t("launcher.image.failed")}</p>}
      {image.state === "ready" && (
        <div className="start-image-preview" aria-hidden="true">
          <div className="start-image-preview__panel">
            <StartPicture picture={image.picture} scale={shown} still />
            <span className="start-image-preview__cards" />
            <span className="start-image-preview__cards" />
          </div>
        </div>
      )}
    </SettingRow>
  );
}

interface StartPanelGroupProps {
  dock: DockSettings;
  controller: SettingsController;
  onUpdate: (patch: Partial<DockSettings>) => void;
}

/** Everything about L8's Start panel: whether it opens, its layout, what it shows. */
export function StartPanelGroup({ dock, controller, onUpdate }: StartPanelGroupProps) {
  const { t } = useI18n();
  const off = dock.startMenu !== "l8";
  const isDashboard = dock.startLayout === "dashboard";
  const showsImage = isDashboard && dock.startCenter === "image";

  const chooseImage = async () => {
    if (!isTauriRuntime) return;
    try {
      const picked = await open({
        multiple: false,
        title: t("dockSettings.startImage.pickerTitle"),
        filters: [{ name: t("dockSettings.startImage.pickerFilter"), extensions: IMAGE_EXTENSIONS }],
      });
      if (typeof picked === "string") onUpdate({ startImage: picked, startCenter: "image" });
    } catch (error) {
      controller.reportError(t("dockSettings.startImage.pickerFailed", { reason: describeError(error) }));
    }
  };

  return (
    <SettingsGroup title={t("dockSettings.start")}>
      <SettingRow
        label={t("dockSettings.startMenu")}
        description={t("dockSettings.startMenu.description")}
        control={
          <Segmented
            label={t("dockSettings.startMenu")}
            value={dock.startMenu}
            options={[
              { value: "l8", label: t("dockSettings.startMenu.l8") },
              { value: "windows", label: t("dockSettings.startMenu.windows") },
            ]}
            onChange={(startMenu) => onUpdate({ startMenu })}
          />
        }
      />
      <SettingRow
        label={t("dockSettings.startLayout")}
        description={t("dockSettings.startLayout.description")}
        disabled={off}
      >
        <div className="start-layouts" role="radiogroup" aria-label={t("dockSettings.startLayout")}>
          {LAYOUTS.map((layout) => (
            <button
              key={layout}
              type="button"
              role="radio"
              aria-checked={dock.startLayout === layout}
              className="start-layout"
              disabled={off}
              onClick={() => onUpdate({ startLayout: layout })}
            >
              <LayoutSketch layout={layout} />
              <span className="start-layout__name">{t(`dockSettings.startLayout.${layout}`)}</span>
              <span className="start-layout__hint">{t(`dockSettings.startLayout.${layout}.hint`)}</span>
            </button>
          ))}
        </div>
      </SettingRow>
      {isDashboard && (
        <SettingRow
          label={t("dockSettings.startCenter")}
          description={t("dockSettings.startCenter.description")}
          disabled={off}
          control={
            <Segmented
              label={t("dockSettings.startCenter")}
              value={dock.startCenter}
              options={[
                { value: "widgets", label: t("dockSettings.startCenter.widgets") },
                { value: "image", label: t("dockSettings.startCenter.image") },
              ]}
              onChange={(startCenter) => onUpdate({ startCenter })}
            />
          }
        />
      )}
      {showsImage && (
        <SettingRow
          label={t("dockSettings.startImage")}
          description={dock.startImage ?? t("dockSettings.startImage.description")}
          disabled={off}
          control={
            <span className="start-image-actions">
              <button type="button" className="button" disabled={off} onClick={() => void chooseImage()}>
                <ImageSquare size={16} />
                {t(dock.startImage ? "dockSettings.startImage.change" : "dockSettings.startImage.choose")}
              </button>
              {dock.startImage && (
                <button
                  type="button"
                  className="icon-button"
                  disabled={off}
                  aria-label={t("dockSettings.startImage.remove")}
                  title={t("dockSettings.startImage.remove")}
                  onClick={() => onUpdate({ startImage: null })}
                >
                  <X size={14} />
                </button>
              )}
            </span>
          }
        />
      )}
      {showsImage && dock.startImage && (
        <ImageSizeRow
          path={dock.startImage}
          scale={dock.startImageScale}
          disabled={off}
          onChange={(startImageScale) => onUpdate({ startImageScale })}
        />
      )}
      {showsImage && (
        <SettingRow
          label={t("dockSettings.startImageSlides")}
          description={t("dockSettings.startImageSlides.description")}
          disabled={off}
          control={
            <Toggle
              label={t("dockSettings.startImageSlides")}
              checked={dock.startImageSlides}
              disabled={off}
              onChange={(startImageSlides) => onUpdate({ startImageSlides })}
            />
          }
        />
      )}
      {isDashboard && (
        <SettingRow
          label={t("dockSettings.startWidgets")}
          description={t("dockSettings.startWidgets.description")}
          disabled={off}
          control={
            <button
              type="button"
              className="button"
              disabled={off || dock.startWidgets.length === 0}
              onClick={() => onUpdate({ startWidgets: [] })}
            >
              {t("dockSettings.startWidgets.reset")}
            </button>
          }
        />
      )}
      <SettingRow
        label={t("dockSettings.startWindowsKey")}
        description={t("dockSettings.startWindowsKey.description")}
        disabled={off}
        control={
          <Toggle
            label={t("dockSettings.startWindowsKey")}
            checked={dock.startWindowsKey}
            disabled={off}
            onChange={(startWindowsKey) => onUpdate({ startWindowsKey })}
          />
        }
      />
      <SettingRow
        label={t("dockSettings.startPhone")}
        description={t("dockSettings.startPhone.description")}
        disabled={off}
        control={
          <Toggle
            label={t("dockSettings.startPhone")}
            checked={dock.startShowPhone}
            disabled={off}
            onChange={(startShowPhone) => onUpdate({ startShowPhone })}
          />
        }
      />
      <SettingRow
        label={t("dockSettings.startBackdrop")}
        description={t("dockSettings.startBackdrop.description")}
        disabled={off}
        control={
          <Toggle
            label={t("dockSettings.startBackdrop")}
            checked={dock.startBackdrop}
            disabled={off}
            onChange={(startBackdrop) => onUpdate({ startBackdrop })}
          />
        }
      />
    </SettingsGroup>
  );
}
