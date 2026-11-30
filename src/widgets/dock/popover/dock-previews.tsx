import { X } from "@phosphor-icons/react";

import { useI18n } from "../../../i18n/i18n-context";
import { backend } from "../../../shared/backend";
import type { PopoverContent, PreviewWindow } from "../../../shared/types";
import { useShellIcon } from "../../../shared/use-shell-icon";

type PreviewsContent = Extract<PopoverContent, { kind: "previews" }>;

/** Height of a live preview; its width follows the window's proportions. */
const PREVIEW_HEIGHT = 124;
const PREVIEW_MIN_WIDTH = 104;
const PREVIEW_MAX_WIDTH = 232;
/** Keep in sync with `.preview__open` padding in popover.css. */
const PREVIEW_CARD_PADDING = 8;

function previewWidth(aspect: number): number {
  const width = Number.isFinite(aspect) && aspect > 0 ? PREVIEW_HEIGHT * aspect : PREVIEW_HEIGHT * 1.6;
  return Math.round(Math.min(PREVIEW_MAX_WIDTH, Math.max(PREVIEW_MIN_WIDTH, width)));
}

function PreviewCard({ window: preview, icon }: { window: PreviewWindow; icon: string | null }) {
  const { t } = useI18n();
  const pick = (close: boolean) => {
    backend.dockPreviewWindow(preview.handle, close).catch((error: unknown) => console.error("Cannot reach the window", error));
  };
  return (
    <div className="preview" data-active={preview.active} data-minimized={preview.minimized}>
      {/* As wide as the preview: a long title is cut, it never widens the card. */}
      <button
        type="button"
        className="preview__open"
        title={preview.title}
        style={{ width: previewWidth(preview.aspect) + PREVIEW_CARD_PADDING * 2 }}
        onClick={() => pick(false)}
      >
        <span className="preview__head">
          {icon && <img className="preview__icon" src={icon} alt="" draggable={false} />}
          <span className="preview__title">{preview.title}</span>
        </span>
        {/* DWM draws the window over this spot, its last image when minimised;
            the icon underneath shows only if Windows has none to give. */}
        <span
          className="preview__slot"
          data-preview-slot={preview.handle}
          style={{ width: previewWidth(preview.aspect), height: PREVIEW_HEIGHT }}
        >
          {preview.minimized && (
            <span className="preview__placeholder">
              {icon && <img src={icon} alt="" draggable={false} />}
              <span>{t("dockPreview.minimized")}</span>
            </span>
          )}
        </span>
      </button>
      <button
        type="button"
        className="preview__close"
        aria-label={t("dockPreview.close", { title: preview.title })}
        title={t("dockPreview.close", { title: preview.title })}
        onClick={() => pick(true)}
      >
        <X size={12} weight="bold" />
      </button>
    </div>
  );
}

/** The live previews of an app's windows, above its icon. */
export function DockPreviews({ content }: { content: PreviewsContent }) {
  const { t } = useI18n();
  const icon = useShellIcon(content.app.executable);
  return (
    <div className="previews" role="group" aria-label={t("dockPreview.label", { name: content.app.name })}>
      {content.windows.map((preview) => (
        <PreviewCard key={preview.handle} window={preview} icon={icon} />
      ))}
    </div>
  );
}
