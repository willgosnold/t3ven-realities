import { describe, expect, test } from "bun:test";
import {
  answerQuestion,
  archiveThread,
  interrupt,
  launchThread,
  markUnread,
  markVisited,
  respondToApproval,
  sendMessage,
  settleThread,
  snoozeThread,
} from "./commands.ts";

const DISPATCH = "orchestration.dispatchCommand";
const id = expect.any(String);

describe("sendMessage", () => {
  test("auto sends like T3 Code's Enter key: start now, let the server steer or queue", () => {
    const req = sendMessage({ threadId: "t", text: "also add a test", messageId: "m1" });
    expect(req).toEqual({
      tag: DISPATCH,
      messageId: "m1",
      payload: {
        type: "message.dispatch", commandId: id, createdBy: "user", creationSource: "mobile", threadId: "t",
        messageId: "m1", text: "also add a test", attachments: [], deliveryIntent: "auto", dispatchMode: { type: "start_immediately" },
      },
    });
  });

  test("steer asks for the running turn; queue waits for it to end", () => {
    expect(sendMessage({ threadId: "t", text: "x", mode: "steer" }).payload).toMatchObject({ deliveryIntent: "steer", dispatchMode: { type: "start_immediately" } });
    const queued = sendMessage({ threadId: "t", text: "x", mode: "queue" }).payload;
    expect(queued.dispatchMode).toEqual({ type: "queue_after_active" });
    expect(queued).not.toHaveProperty("deliveryIntent");
  });

  test("each send gets its own message and command ids", () => {
    const a = sendMessage({ threadId: "t", text: "x" });
    const b = sendMessage({ threadId: "t", text: "x" });
    expect(a.messageId).not.toBe(b.messageId);
    expect(a.payload.messageId).toBe(a.messageId);
    expect(a.payload.commandId).not.toBe(b.payload.commandId);
  });
});

test("thread commands", () => {
  expect(interrupt("t")).toEqual({ tag: DISPATCH, payload: { type: "thread.stop", commandId: id, threadId: "t" } });
  expect(respondToApproval("t", "r", "acceptForSession").payload).toEqual({
    type: "runtime-request.respond", commandId: id, threadId: "t", requestId: "r", decision: "acceptForSession",
  });
  expect(answerQuestion("t", "r", { color: "Blue", extras: ["a", "b"] }).payload).toEqual({
    type: "runtime-request.respond", commandId: id, threadId: "t", requestId: "r", answers: { color: "Blue", extras: ["a", "b"] },
  });
  expect(settleThread("t").payload).toEqual({ type: "thread.settle", commandId: id, threadId: "t" });
  expect(snoozeThread("t", "2026-12-08T13:00:00.000Z").payload).toEqual({
    type: "thread.snooze", commandId: id, threadId: "t", snoozedUntil: "2026-12-08T13:00:00.000Z",
  });
  expect(archiveThread("t").payload).toEqual({ type: "thread.archive", commandId: id, threadId: "t" });
  expect(markVisited("t", "2026-12-07T10:00:00.000Z").payload).toEqual({
    type: "thread.visit", commandId: id, threadId: "t", visitedAt: "2026-12-07T10:00:00.000Z", opened: true,
  });
  expect(markUnread("t").payload).toEqual({ type: "thread.mark-unread", commandId: id, threadId: "t" });
});

describe("launchThread", () => {
  const base = { projectId: "p", title: "fix it", text: "fix the bug", model: { instanceId: "claudeAgent", model: "claude-haiku-5-5" }, runtimeMode: "full-access" as const };

  test("runs in the project root by default", () => {
    expect(launchThread(base)).toEqual({
      tag: "orchestration.launchThread",
      payload: {
        commandId: id, creationSource: "mobile", projectId: "p", title: "fix it",
        modelSelection: { instanceId: "claudeAgent", model: "claude-haiku-5-5" }, runtimeMode: "full-access",
        interactionMode: "default", workspaceStrategy: { type: "root" }, initialMessage: { text: "fix the bug", attachments: [] },
      },
    });
  });

  test("a worktree starts from the given ref, a plan thread in plan mode", () => {
    const p = launchThread({ ...base, worktree: { baseRef: "origin/main", branch: "fix/x" }, plan: true }).payload;
    expect(p.workspaceStrategy).toEqual({ type: "worktree", baseRef: "origin/main", branch: "fix/x" });
    expect(p.interactionMode).toBe("plan");
  });
});
