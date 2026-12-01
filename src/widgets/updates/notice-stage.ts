import type { UpdateState } from "../../shared/types";

/** What the notch notice says about the update, from found to installing. */
export type NoticeStage =
  | { stage: "available"; version: string }
  | { stage: "downloading"; version: string; /** Whole percents, or null when the size is unknown. */ percent: number | null }
  | { stage: "installing"; version: string };

/**
 * The notice after one update event. A found update starts it, the install
 * moves it along, and being up to date ends it. The in-between states keep
 * it as it was (a check running again must not make it blink), and a failed
 * install brings back the "available" stage so the user can try again.
 */
export function noticeAfter(previous: NoticeStage | null, state: UpdateState): NoticeStage | null {
  switch (state.status) {
    case "available":
      return { stage: "available", version: state.version };
    case "downloading": {
      const percent = state.totalBytes ? Math.min(100, Math.floor((state.downloadedBytes * 100) / state.totalBytes)) : null;
      return { stage: "downloading", version: state.version, percent };
    }
    case "installing":
      return { stage: "installing", version: state.version };
    case "upToDate":
      return null;
    case "failed":
      return previous ? { stage: "available", version: previous.version } : null;
    default:
      return previous;
  }
}
