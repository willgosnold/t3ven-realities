import { describe, expect, test } from "bun:test";
import { decodeShellItem, decodeThread } from "./decode.ts";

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

test("a thread keeps its snooze and when its question was asked, so the HUD can follow T3 Code's snooze rule", () => {
  const t = decodeThread(row({
    snoozedUntil: "2026-12-07T11:05:00.000Z", snoozedAt: "2026-12-07T10:06:00.000Z",
    pendingRuntimeRequest: { id: "q", kind: "user_input", createdAt: "2026-12-07T10:04:00.000Z" },
  }))!;
  expect([t.snoozedUntil, t.snoozedAt, t.latestRunCompletedAt]).toEqual(["2026-12-07T11:05:00.000Z", "2026-12-07T10:06:00.000Z", "2026-12-07T10:05:00.000Z"]);
  expect(t.pendingRuntimeRequest?.createdAt).toBe("2026-12-07T10:04:00.000Z");
  expect(decodeThread(row({}))!.snoozedUntil).toBeNull();
});

describe("the thread's pull request, as T3 Code's sidebar picks it", () => {
  // A link as a 0.1.15 server sends it, cut to the fields the HUD reads.
  const link = (number: number, snapshot: Record<string, unknown> | null, over: Record<string, unknown> = {}) => ({
    host: "github.com", repository: "o/r", number, url: `https://github.com/o/r/pull/${number}`, source: "agent",
    linkedAt: "2026-12-07T10:00:00.000Z", stack: null,
    snapshot: snapshot && {
      state: "open", isDraft: false, title: "t", headBranch: "h", baseBranch: "main", updatedAt: "2026-12-07T10:00:00.000Z",
      syncedAt: "2026-12-07T10:00:00.000Z", additions: 120, deletions: 30, changedFiles: 4, checksState: "passing",
      mergeability: "mergeable", ...snapshot,
    },
    ...over,
  });
  const prOf = (over: Record<string, unknown>) => decodeThread(row(over))!.pullRequest;

  test("an open PR keeps its number, state, checks and diff", () => {
    expect(prOf({ pullRequests: [link(12, {})] })).toEqual({ number: 12, state: "open", checks: "passing", diff: { additions: 120, deletions: 30, files: 4 } });
  });

  test("a draft is its own state, and an unknown checks value is none", () => {
    expect(prOf({ pullRequests: [link(3, { isDraft: true, checksState: "weird" })] })).toMatchObject({ state: "draft", checks: null });
    expect(prOf({ pullRequests: [link(3, { checksState: null, changedFiles: undefined })] })).toMatchObject({ checks: null, diff: { files: null } });
  });

  test("the open PR wins over merged ones, and the open one linked last over other open ones", () => {
    const merged = link(1, { state: "merged", updatedAt: "2026-12-07T12:00:00.000Z" });
    expect(prOf({ pullRequests: [merged, link(2, {})] })!.number).toBe(2);
    expect(prOf({ pullRequests: [link(2, {}), link(5, {}, { linkedAt: "2026-12-07T11:00:00.000Z" }), merged] })!.number).toBe(5);
  });

  test("with nothing open, the PR updated last", () => {
    const old = link(1, { state: "merged", updatedAt: "2026-12-07T09:00:00.000Z" });
    const recent = link(2, { state: "closed", updatedAt: "2026-12-07T11:00:00.000Z" });
    expect(prOf({ pullRequests: [recent, old] })).toMatchObject({ number: 2, state: "closed" });
  });

  test("a dismissed link does not count, and the branch's PR stands in, number only", () => {
    const branchPullRequest = { projectId: "p", repository: "o/r", number: 9, url: "https://github.com/o/r/pull/9" };
    expect(prOf({ pullRequests: [link(4, {}, { source: "stack-dismissed" })], branchPullRequest })).toEqual({ number: 9, state: null, checks: null, diff: null });
  });

  test("a link T3 Code has not read yet is open, with nothing else known", () => {
    expect(prOf({ pullRequests: [link(6, null)] })).toEqual({ number: 6, state: null, checks: null, diff: null });
  });

  test("an older server without pullRequests falls back to linkedPullRequest", () => {
    expect(prOf({ linkedPullRequest: { projectId: "p", repository: "o/r", number: 8, url: "u" } })!.number).toBe(8);
  });

  test("no PR at all is null, and so is a malformed one", () => {
    expect(prOf({})).toBeNull();
    expect(prOf({ pullRequests: [], branchPullRequest: null })).toBeNull();
    expect(prOf({ pullRequests: [{ number: "12" }, link(0, {})] })).toBeNull();
  });
});

describe("thread model", () => {
  test("reads the thread's model selection in either options form", () => {
    const base = { id: "t", projectId: "p", title: "x", status: "idle", updatedAt: "2026-12-01T00:00:00.000Z" };
    expect(decodeThread({ ...base, modelSelection: { instanceId: "claudeAgent", model: "claude-opus-5-5", options: [{ id: "effort", value: "low" }] } })?.model)
      .toEqual({ instanceId: "claudeAgent", model: "claude-opus-5-5", options: [{ id: "effort", value: "low" }] });
    expect(decodeThread({ ...base, modelSelection: { provider: "codex", model: "gpt-6.1-terra", options: { reasoningEffort: "high", n: 3 } } })?.model)
      .toEqual({ instanceId: "codex", model: "gpt-6.1-terra", options: [{ id: "reasoningEffort", value: "high" }] });
    expect(decodeThread(base)?.model).toBeNull();
  });
});

describe("a thread moved to another machine", () => {
  const moved = { id: "t-moved", title: "dark mode", status: "completed", handoff: { state: "departed", handoffId: "h", environmentId: "env-bob", label: "bob", threadId: "t-there" } };
  test("leaves this machine's shell: its copy there is the live one", () => {
    expect(decodeShellItem({ kind: "thread.updated", sequence: 5, location: "active", thread: moved })).toEqual({ kind: "thread.removed", sequence: 5, location: "active", threadId: "t-moved" });
    const snap = decodeShellItem({ kind: "snapshot", snapshot: { snapshotSequence: 1, threads: [moved, { id: "t-here", title: "stays" }], archivedThreads: [], projects: [] } });
    expect(snap?.kind === "snapshot" && snap.threads.map((t) => t.id)).toEqual(["t-here"]);
  });

  test("a move still under way keeps the thread here", () => {
    const moving = { ...moved, handoff: { ...moved.handoff, state: "departing" } };
    expect(decodeShellItem({ kind: "thread.updated", sequence: 5, location: "active", thread: moving })?.kind).toBe("thread.updated");
  });
});
