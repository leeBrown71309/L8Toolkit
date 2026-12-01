import { describe, expect, test } from "bun:test";

import { noticeAfter, type NoticeStage } from "./notice-stage";

const AVAILABLE: NoticeStage = { stage: "available", version: "0.2.2" };

describe("update notice stage", () => {
  test("a found update starts the notice, a newer one replaces it", () => {
    expect(noticeAfter(null, { status: "available", version: "0.2.2", notes: "", publishedAtMs: null })).toEqual(AVAILABLE);
    expect(noticeAfter(AVAILABLE, { status: "available", version: "0.2.3", notes: "", publishedAtMs: null })).toEqual({
      stage: "available",
      version: "0.2.3",
    });
  });

  test("a check running again keeps the notice as it was", () => {
    expect(noticeAfter(AVAILABLE, { status: "checking" })).toEqual(AVAILABLE);
    expect(noticeAfter(null, { status: "checking" })).toBeNull();
  });

  test("the download reports whole percents, or none when the size is unknown", () => {
    expect(noticeAfter(AVAILABLE, { status: "downloading", version: "0.2.2", downloadedBytes: 425, totalBytes: 1000 })).toEqual({
      stage: "downloading",
      version: "0.2.2",
      percent: 42,
    });
    expect(noticeAfter(AVAILABLE, { status: "downloading", version: "0.2.2", downloadedBytes: 425, totalBytes: null })).toEqual({
      stage: "downloading",
      version: "0.2.2",
      percent: null,
    });
  });

  test("installing moves the notice along, being up to date ends it", () => {
    expect(noticeAfter(AVAILABLE, { status: "installing", version: "0.2.2" })).toEqual({ stage: "installing", version: "0.2.2" });
    expect(noticeAfter(AVAILABLE, { status: "upToDate" })).toBeNull();
  });

  test("a failed install brings the install button back", () => {
    const downloading: NoticeStage = { stage: "downloading", version: "0.2.2", percent: 30 };
    expect(noticeAfter(downloading, { status: "failed", message: "offline" })).toEqual(AVAILABLE);
    expect(noticeAfter(null, { status: "failed", message: "offline" })).toBeNull();
  });
});
