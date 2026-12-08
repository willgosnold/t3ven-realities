import { describe, expect, test } from "bun:test";
import { decodeThread } from "./decode.ts";

// Shell rows as a 0.1.15 server sends them, cut to the fields the unseen rule reads.
const row = (over: Record<string, unknown>) => ({
  id: "t", projectId: "p", title: "x", status: "completed", latestRunId: "r1",
  latestRunRequestedAt: "2026-12-07T09:59:00.000Z", latestRunStartedAt: "2026-12-07T10:00:00.000Z",
  latestRunCompletedAt: "2026-12-07T10:05:00.000Z", lastVisitedAt: "2026-12-07T10:01:00.000Z",
  updatedAt: "2026-12-07T10:05:00.000Z", ...over,
});
const unseen = (over: Record<string, unknown>) => decodeThread(row(over))!.unseen;

describe("unseen, by T3 Code's sidebar rule", () => {
  test("a run that completed after the last visit is finished and unseen", () => {
    expect(unseen({})).toBe("finished");
    expect(decodeThread(row({}))!.lastVisitedAt).toBe("2026-12-07T10:01:00.000Z");
  });

  test("a visit at or after completion clears it", () => {
    expect(unseen({ lastVisitedAt: "2026-12-07T10:05:00.000Z" })).toBeNull();
  });

  test("a thread never visited does not count as finished unseen", () => {
    expect(unseen({ lastVisitedAt: null })).toBeNull();
  });

  test("interrupted and cancelled runs never count", () => {
    expect(unseen({ status: "interrupted" })).toBeNull();
    expect(unseen({ status: "cancelled" })).toBeNull();
  });

  test("a failed run is unseen until visited, even if never visited", () => {
    expect(unseen({ status: "failed" })).toBe("failed");
    expect(unseen({ status: "failed", lastVisitedAt: null })).toBe("failed");
    expect(unseen({ status: "failed", lastVisitedAt: "2026-12-07T11:00:00.000Z" })).toBeNull();
  });

  test("a running thread or one with no runs is not unseen", () => {
    expect(unseen({ status: "running", latestRunCompletedAt: null })).toBeNull();
    expect(unseen({ latestRunId: null, status: "idle" })).toBeNull();
  });

  test("an older server without latestRunCompletedAt dates an idle thread by updatedAt", () => {
    expect(unseen({ status: "idle", latestRunCompletedAt: undefined })).toBe("finished");
  });
});

test("a thread keeps when its latest run started, so a working row can show how long", () => {
  expect(decodeThread(row({ status: "running", latestRunCompletedAt: null }))!.latestRunStartedAt).toBe("2026-12-07T10:00:00.000Z");
  expect(decodeThread(row({ latestRunStartedAt: undefined }))!.latestRunStartedAt).toBeNull();
});
