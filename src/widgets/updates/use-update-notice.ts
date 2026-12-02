import { useCallback, useEffect, useRef, useState } from "react";

import { backend, BACKEND_EVENTS } from "../../shared/backend";
import type { UpdateState } from "../../shared/types";
import { useBackendEvent } from "../../shared/use-backend-event";

import { noticeAfter, type NoticeStage } from "./notice-stage";

const DISMISSED_VERSION_KEY = "l8.dismissedUpdateVersion";

/** The version whose notice the user closed; a newer one shows its own notice. */
function readDismissedVersion(): string | null {
  try {
    return window.localStorage.getItem(DISMISSED_VERSION_KEY);
  } catch {
    // Storage can be blocked: the notice then simply comes back at each start.
    return null;
  }
}

function writeDismissedVersion(version: string): void {
  try {
    window.localStorage.setItem(DISMISSED_VERSION_KEY, version);
  } catch {
    // See readDismissedVersion.
  }
}

export interface UpdateNotice {
  /** What to show, or null when there is nothing to announce. */
  notice: NoticeStage | null;
  /** Closes the notice for this version (it stays closed across restarts). */
  dismiss: () => void;
  /** Downloads and installs the update; the app restarts by itself. */
  install: () => void;
}

/**
 * The update notice of the notch: shown while an update is available or being
 * installed, until the user closes it. Rust owns the update state; this
 * mirrors it.
 */
export function useUpdateNotice(): UpdateNotice {
  const [stage, setStage] = useState<NoticeStage | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(readDismissedVersion);

  useEffect(() => {
    let alive = true;
    backend
      .updateState()
      .then((state) => {
        if (alive) setStage((previous) => noticeAfter(previous, state));
      })
      .catch((error: unknown) => console.error("Cannot read the update state", error));
    return () => {
      alive = false;
    };
  }, []);

  useBackendEvent<UpdateState>(BACKEND_EVENTS.updateState, (state) => setStage((previous) => noticeAfter(previous, state)));

  const dismiss = useCallback(() => {
    if (stage === null) return;
    writeDismissedVersion(stage.version);
    setDismissed(stage.version);
  }, [stage]);

  const install = useCallback(() => {
    // Progress arrives through events; a failure brings the install button back.
    backend.updateInstall().catch((error: unknown) => console.error("Cannot install the update", error));
  }, []);

  const notice = stage !== null && stage.version !== dismissed ? stage : null;

  // A short sound, once per version, as its notice first appears (not again
  // for a retried install or a periodic check that finds the same update).
  const chimedVersionRef = useRef<string | null>(null);
  useEffect(() => {
    if (notice?.stage !== "available" || chimedVersionRef.current === notice.version) return;
    chimedVersionRef.current = notice.version;
    backend.notchPlayNoticeSound().catch((error: unknown) => console.error("Cannot play the notice sound", error));
  }, [notice]);

  return { notice, dismiss, install };
}
