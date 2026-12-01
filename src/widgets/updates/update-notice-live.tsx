import { ArrowCircleUp, X } from "@phosphor-icons/react";

import { useI18n } from "../../i18n/i18n-context";

import type { NoticeStage } from "./notice-stage";

import "./update-notice-live.css";

interface UpdateNoticeLiveProps {
  notice: NoticeStage;
  visible: boolean;
  /** The notice itself was clicked. */
  onOpen: () => void;
  /** The Install button was clicked. */
  onInstall: () => void;
  /** The cross was clicked. */
  onDismiss: () => void;
}

/**
 * An update is ready: the notch swells and stays that way until the user
 * closes it with the cross, the way a phone keeps a banner. The button
 * installs it right here; clicking the rest of the notice opens the update
 * settings. While it installs, the notice follows the progress.
 */
export function UpdateNoticeLive({ notice, visible, onOpen, onInstall, onDismiss }: UpdateNoticeLiveProps) {
  const { t } = useI18n();
  const tabIndex = visible ? 0 : -1;
  const available = notice.stage === "available";
  const title = available ? t("updates.notice.title") : t("updates.notice.updating");
  const subtitle =
    notice.stage === "available"
      ? t("updates.notice.text", { version: notice.version })
      : notice.stage === "installing"
        ? t("updates.notice.installing")
        : notice.percent === null
          ? t("updates.notice.downloadingUnknown")
          : t("updates.notice.downloading", { percent: String(notice.percent) });
  return (
    <div className="update-notice" data-visible={visible} data-stage={notice.stage} aria-hidden={!visible}>
      <button type="button" className="update-notice__main" tabIndex={tabIndex} aria-label={t("updates.notice.open")} onClick={onOpen}>
        <span className="update-notice__icon">
          <ArrowCircleUp size={22} weight="fill" />
        </span>
        <span className="update-notice__text">
          <span className="update-notice__title">{title}</span>
          <span className="update-notice__subtitle" aria-live="polite">
            {subtitle}
          </span>
        </span>
      </button>
      {available && (
        <div className="update-notice__actions">
          <button type="button" className="update-notice__install" tabIndex={tabIndex} onClick={onInstall}>
            {t("updates.notice.install")}
          </button>
          <button type="button" className="update-notice__close" tabIndex={tabIndex} aria-label={t("updates.notice.dismiss")} onClick={onDismiss}>
            <X size={14} weight="bold" />
          </button>
        </div>
      )}
    </div>
  );
}
