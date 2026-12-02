import { X } from "@phosphor-icons/react";

import { useI18n } from "../../../i18n/i18n-context";
import { backend } from "../../../shared/backend";
import type { PopoverContent, PreviewWindow } from "../../../shared/types";
import { useShellIcon } from "../../../shared/use-shell-icon";

type PreviewsContent = Extract<PopoverContent, { kind: "previews" }>;

/** Height of a live preview; its width follows the window's proportions. */
const PREVIEW_HEIGHT = 124;
/** Many windows: the previews shrink down to this height, then overhang the dock. */
const PREVIEW_MIN_HEIGHT = 64;
const PREVIEW_HEIGHT_STEP = 4;
const PREVIEW_MIN_WIDTH = 104;
const PREVIEW_MAX_WIDTH = 232;
/** Keep in sync with popover.css: `.preview__open` padding, `.previews` gap
 * and padding, the small dock's shoulders. */
const PREVIEW_CARD_PADDING = 8;
const PREVIEWS_GAP = 6;
const PREVIEWS_PADDING = 6;
const PREVIEWS_SHOULDERS = 11;

/** Width of a preview `height` tall: the window's proportions, within bounds that scale with it. */
function previewWidth(aspect: number, height: number): number {
  const ratio = height / PREVIEW_HEIGHT;
  const width = Number.isFinite(aspect) && aspect > 0 ? height * aspect : height * 1.6;
  return Math.round(Math.min(PREVIEW_MAX_WIDTH * ratio, Math.max(PREVIEW_MIN_WIDTH * ratio, width)));
}

/** The whole small dock's width for previews `height` tall, its shoulders included. */
function previewsWidth(windows: PreviewWindow[], height: number): number {
  const cards = windows.reduce(
    (sum, window) => sum + previewWidth(window.aspect, height) + PREVIEW_CARD_PADDING * 2,
    0,
  );
  return cards + PREVIEWS_GAP * (windows.length - 1) + PREVIEWS_PADDING * 2 + PREVIEWS_SHOULDERS * 2;
}

export interface PreviewsFit {
  /** Height of each live preview. */
  height: number;
  /**
   * Still wider than the dock at the smallest height: the row stays one row
   * and overhangs the dock, standing on it through a neck as wide as the
   * dock's flat top edge (popover.css).
   */
  overhang: boolean;
}

/** The tallest previews (one row, always) that fit on the dock's flat top edge. */
export function fitPreviews(windows: PreviewWindow[], maxWidth: number | null): PreviewsFit {
  if (maxWidth === null) return { height: PREVIEW_HEIGHT, overhang: false };
  for (let height = PREVIEW_HEIGHT; height >= PREVIEW_MIN_HEIGHT; height -= PREVIEW_HEIGHT_STEP) {
    if (previewsWidth(windows, height) <= maxWidth) return { height, overhang: false };
  }
  return { height: PREVIEW_MIN_HEIGHT, overhang: true };
}

interface PreviewCardProps {
  window: PreviewWindow;
  /** The icon of the app the previews stand for, for windows that name none of their own. */
  fallbackExecutable: string | null;
  height: number;
}

function PreviewCard({ window: preview, fallbackExecutable, height }: PreviewCardProps) {
  const { t } = useI18n();
  // Previews of a group mix apps: each window wears its own app's icon.
  const icon = useShellIcon(preview.executable ?? fallbackExecutable);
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
        style={{ width: previewWidth(preview.aspect, height) + PREVIEW_CARD_PADDING * 2 }}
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
          style={{ width: previewWidth(preview.aspect, height), height }}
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
  const { height } = fitPreviews(content.windows, content.maxWidth);
  return (
    <div
      className="previews"
      role="group"
      aria-label={t("dockPreview.label", { name: content.app.name })}
    >
      {content.windows.map((preview) => (
        <PreviewCard key={preview.handle} window={preview} fallbackExecutable={content.app.executable} height={height} />
      ))}
    </div>
  );
}
