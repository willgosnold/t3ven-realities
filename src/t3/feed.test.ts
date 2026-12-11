import { describe, expect, test } from "bun:test";
import { ACTIVITY_LIMIT, applyThreadItems, deliveryOf, emptyFeed, lastTurn } from "./feed.ts";
import { decodeBoundedSnapshot, decodeHistoryPage, decodeThreadItem } from "./thread-decode.ts";
import type { ThreadFeed } from "./types.ts";
import { OLD_HUD_SUFFIXES } from "./old-hud.ts";

// Wire values shaped like `orchestration.subscribeThread` output from a live 0.1.15 server.
const T = "thread-1";
let seq = 100;
const event = (type: string, payload: object) => ({ kind: "event", sequence: ++seq, event: { type, payload } });
const run = (id: string, ordinal: number, status: string, userMessageId = `msg-${id}`) => ({ id, ordinal, status, userMessageId, threadId: T });
const message = (id: string, role: string, text: string, createdAt: string, streaming = false) =>
  ({ id, role, text, streaming, createdAt, threadId: T });
const tool = (id: string, ordinal: number, fields: object) =>
  ({ id, ordinal, status: "completed", title: null, nativeItemRef: { nativeId: `native-${id}` }, ...fields });
const request = (id: string, kind: string, status: string, nativeId: string | null = null) =>
  ({ id, kind, status, nativeRequestRef: nativeId ? { nativeId } : null, createdAt: "2026-12-07T10:00:00Z" });
const snapshot = (p: { runs?: object[]; messages?: object[]; requests?: object[]; items?: object[]; cursor?: string }) => ({
  kind: "snapshot",
  snapshotSequence: 100,
  ...(p.cursor ? { historyCursor: p.cursor, hasMoreHistory: true } : { historyCursor: null, hasMoreHistory: false }),
  projection: {
    runs: p.runs ?? [],
    messages: p.messages ?? [],
    runtimeRequests: p.requests ?? [],
    turnItems: [],
    visibleTurnItems: (p.items ?? []).map((item) => ({ visibility: "local", item })),
  },
});

const feedOf = (values: unknown[], from: ThreadFeed = emptyFeed(T)) =>
  applyThreadItems(from, values.flatMap((v) => decodeThreadItem(v) ?? []));

describe("activity", () => {
  test("labels each kind of work in plain ASCII, newest last", () => {
    const f = feedOf([
      snapshot({
        runs: [run("r1", 1, "running")],
        items: [
          tool("c1", 3, { type: "command_execution", input: "/bin/bash -lc 'pnpm test --filter api'" }),
          tool("d1", 4, { type: "dynamic_tool", toolName: "Read", title: "Read /home/me/repo/src/auth.ts", input: { file_path: "/home/me/repo/src/auth.ts" } }),
          tool("e1", 5, { type: "file_change", fileName: "/home/me/repo/src/model.ts", status: "running" }),
          tool("x1", 6, { type: "command_execution", input: "false", exitCode: 1 }),
          tool("m1", 7, { type: "dynamic_tool", toolName: "t3-code.watch_pull_request", input: { url: "https://x/pull/1" } }),
          tool("r1", 2, { type: "reasoning", text: "thinking" }),
          tool("q1", 8, { type: "command_execution", input: "echo “hi” — done" }),
        ],
      }),
      { kind: "synchronized" },
    ]);
    expect(f.synchronized).toBe(true);
    expect(f.activity.map((a) => [a.label, a.state])).toEqual([
      ["Run: pnpm test --filter api", "done"],
      ["Read src/auth.ts", "done"],
      ["Edit src/model.ts", "running"],
      ["Run: false", "failed"],
      ["watch_pull_request https://x/pull/1", "done"],
      ['Run: echo "hi" - done', "done"],
    ]);
  });

  test("keeps only the most recent work, and updates an item in place", () => {
    const items = Array.from({ length: ACTIVITY_LIMIT + 3 }, (_, i) =>
      tool(`c${i}`, i, { type: "command_execution", input: `step ${i}`, status: "running" }),
    );
    let f = feedOf([snapshot({ items })]);
    expect(f.activity).toHaveLength(ACTIVITY_LIMIT);
    expect(f.activity.at(-1)!.label).toBe(`Run: step ${ACTIVITY_LIMIT + 2}`);
    expect(f.activity[0]!.label).toBe("Run: step 3");
    f = feedOf([event("turn-item.updated", tool(`c${ACTIVITY_LIMIT + 2}`, ACTIVITY_LIMIT + 2, { type: "command_execution", input: "done now", exitCode: 0 }))], f);
    expect(f.activity).toHaveLength(ACTIVITY_LIMIT);
    expect(f.activity.at(-1)).toMatchObject({ label: "Run: done now", state: "done" });
  });

  test("clips long labels", () => {
    const f = feedOf([snapshot({ items: [tool("c", 1, { type: "command_execution", input: "x".repeat(200) })] })]);
    expect(f.activity[0]!.label.length).toBeLessThanOrEqual(48);
    expect(f.activity[0]!.label.endsWith("...")).toBe(true);
  });
});

describe("the operator's messages", () => {
  const userItem = (id: string, ordinal: number, messageId: string, text: string, inputIntent: string, createdBy = "user") =>
    ({ id, ordinal, status: "completed", type: "user_message", messageId, text, inputIntent, createdBy });

  test("show on the ticker once they land, with how the server took them", () => {
    let f = feedOf([snapshot({ runs: [run("r1", 1, "running", "m0")], items: [userItem("u0", 1, "m0", "fix the bug", "turn_start"), tool("c1", 2, { type: "command_execution", input: "ls" })] })]);
    expect(deliveryOf(f, "m0")).toBe("started");
    expect(deliveryOf(f, "m1")).toBeNull();
    f = feedOf([event("turn-item.updated", userItem("u1", 3, "m1", "also add a test" + OLD_HUD_SUFFIXES[0], "steer"))], f);
    expect(f.activity.map((a) => a.label)).toEqual(["You: fix the bug", "Run: ls", "You: also add a test"]);
    expect(deliveryOf(f, "m1")).toBe("steered");
  });

  test("a queued message shows only as its run until the run starts", () => {
    const f = feedOf([snapshot({ runs: [run("r1", 1, "running", "m0"), run("r2", 2, "queued", "m2")] })]);
    expect(deliveryOf(f, "m2")).toBe("queued");
    expect(f.queued).toBe(1);
  });

  test("messages other agents send are not the operator's", () => {
    const f = feedOf([snapshot({ items: [userItem("u0", 1, "m0", "scheduled", "turn_start", "agent")] })]);
    expect(f.activity).toEqual([]);
  });
});

describe("status", () => {
  test("an active run wins over a queued follow-up, and gives the run to interrupt", () => {
    const f = feedOf([snapshot({ runs: [run("r1", 1, "completed"), run("r2", 2, "running"), run("r3", 3, "queued")] })]);
    expect(f.status).toBe("running");
    expect(f.activeRunId).toBe("r2");
    const g = feedOf([event("run.updated", run("r2", 2, "completed")), event("run.updated", run("r3", 3, "completed"))], f);
    expect(g.status).toBe("completed");
    expect(g.activeRunId).toBeNull();
  });

  test("a stop leaves queued messages held, and the thread reads as stopped", () => {
    const f = feedOf([snapshot({ runs: [run("r1", 1, "interrupted"), run("r2", 2, "queued")] })]);
    expect(f.status).toBe("interrupted");
    expect(f.queued).toBe(1);
    expect(f.activeRunId).toBeNull();
  });

  test("a thread with no runs is idle", () => {
    expect(feedOf([snapshot({})]).status).toBe("idle");
  });
});

describe("reply", () => {
  test("follows the latest assistant message while it streams", () => {
    let f = feedOf([snapshot({ messages: [message("u1", "user", "go", "2026-12-07T10:00:00Z"), message("a0", "assistant", "old", "2026-12-07T09:00:00Z")] })]);
    expect(f.reply?.text).toBe("old");
    f = feedOf([event("message.updated", message("a1", "assistant", "Hel", "2026-12-07T10:00:01Z", true))], f);
    expect(f.reply).toMatchObject({ messageId: "a1", text: "Hel", streaming: true });
    f = feedOf([{ kind: "text-delta", sequence: ++seq, target: "message", id: "a1", offset: 3, chunk: "lo, ", occurredAt: "" }], f);
    f = feedOf([{ kind: "text-delta", sequence: ++seq, target: "turn-item", id: "a1", offset: 0, chunk: "ignored", occurredAt: "" }], f);
    f = feedOf([{ kind: "text-delta", sequence: ++seq, target: "message", id: "a1", offset: 7, chunk: "world", occurredAt: "", done: true }], f);
    expect(f.reply).toMatchObject({ text: "Hello, world", streaming: false });
  });

  test("ignores a delta past the end of the text it holds", () => {
    let f = feedOf([event("message.updated", message("a1", "assistant", "abc", "2026-12-07T10:00:01Z", true))]);
    f = feedOf([{ kind: "text-delta", sequence: ++seq, target: "message", id: "a1", offset: 10, chunk: "zzz", occurredAt: "" }], f);
    expect(f.reply?.text).toBe("abc");
  });

  describe("a thread moved here from another machine", () => {
    // T3 imports the conversation as run-less history stamped with the other machine's clock, which
    // may run ahead of this one's; the continuation's reply is this machine's, from a run.
    const history = [message("h0", "user", "fix it", "2026-12-07T10:10:00Z"), { ...message("h1", "assistant", "old reply from there", "2026-12-07T10:10:05Z"), runId: null }];
    const continuation = { ...message("a1", "assistant", "picked up here", "2026-12-07T10:00:30Z"), runId: "run-1" };

    test("the continuation's reply beats the imported history in one snapshot, whatever the clocks", () => {
      const f = feedOf([snapshot({ runs: [run("run-1", 1, "completed")], messages: [...history, continuation] })]);
      expect(f.reply?.text).toBe("picked up here");
    });

    test("and when the history arrives first and the reply after it", () => {
      let f = feedOf([snapshot({ messages: history })]);
      expect(f.reply?.text).toBe("old reply from there");
      f = feedOf([event("message.updated", { ...continuation, text: "pick", streaming: true })], f);
      expect(f.reply).toMatchObject({ messageId: "a1", streaming: true });
      f = feedOf([event("message.updated", continuation)], f);
      expect(f.reply?.text).toBe("picked up here");
    });

    test("and a late copy of the history never takes the reply back", () => {
      let f = feedOf([snapshot({ runs: [run("run-1", 1, "completed")], messages: [continuation] })]);
      f = feedOf([event("message.updated", history[1]!)], f);
      expect(f.reply?.text).toBe("picked up here");
    });
  });

  test("an update to an older message does not replace the newest one", () => {
    let f = feedOf([event("message.updated", message("a2", "assistant", "new", "2026-12-07T10:00:02Z"))]);
    f = feedOf([event("message.updated", message("a1", "assistant", "edited old", "2026-12-07T10:00:01Z"))], f);
    expect(f.reply?.text).toBe("new");
  });

});

describe("pending", () => {
  const cmd = tool("c1", 4, { type: "command_execution", status: "running", input: "/bin/bash -lc \"pnpm db:migrate --env staging\"" });
  const approvalItem = { id: "ap1", ordinal: 5, type: "approval_request", status: "waiting", requestId: "req1", requestKind: "command", prompt: "pnpm db:migrate" };

  test("a command approval carries the real command, and clears when answered", () => {
    let f = feedOf([snapshot({ runs: [run("r1", 1, "running")], items: [cmd, approvalItem], requests: [request("req1", "command", "pending", "native-c1")] })]);
    expect(f.pending).toEqual({
      kind: "approval",
      id: "req1",
      requestKind: "command",
      command: "pnpm db:migrate --env staging",
      file: null,
      preview: [],
      prompt: "pnpm db:migrate",
      decisions: ["accept", "acceptForSession", "decline"],
    });
    f = feedOf([event("runtime-request.updated", request("req1", "command", "resolved", "native-c1")), event("turn-item.updated", { ...approvalItem, status: "completed" })], f);
    expect(f.pending).toBeNull();
  });

  test("a file approval carries the path and the first lines of the change when the provider sent them", () => {
    const fc = tool("f1", 4, { type: "file_change", status: "running", fileName: "/repo/src/tax.ts", diffStr: "@@ -1 +1 @@\n-a\n+b\n+c\n+d\n+e" });
    const f = feedOf([
      event("turn-item.updated", fc),
      event("runtime-request.updated", request("req2", "file-change", "pending", "native-f1")),
      event("turn-item.updated", { ...approvalItem, requestId: "req2", requestKind: "file-change", prompt: "tax.ts", options: [{ decision: "accept", label: "Yes" }, { decision: "decline", label: "No" }] }),
    ]);
    expect(f.pending).toMatchObject({ kind: "approval", file: "/repo/src/tax.ts", command: null, preview: ["@@ -1 +1 @@", "-a", "+b", "+c"], prompt: "tax.ts", decisions: ["accept", "decline"] });
  });

  test("an approval whose tool item is unknown still shows the prompt", () => {
    const f = feedOf([event("runtime-request.updated", request("req3", "file-change", "pending", "native-gone")), event("turn-item.updated", { ...approvalItem, requestId: "req3", prompt: "g2-demo.txt" })]);
    expect(f.pending).toMatchObject({ kind: "approval", file: null, prompt: "g2-demo.txt" });
  });

  test("a question carries each question with its options", () => {
    const q = {
      id: "uq1", ordinal: 3, type: "user_input_request", status: "waiting", requestId: "req4",
      questions: [
        { id: "q-color", header: "Demo color", question: "Which color?", options: [{ label: "Red", description: "Use red." }, { label: "Blue", description: "Use blue.", value: "blue" }] },
        { id: "q-many", header: "Extras", question: "Which extras?", options: [{ label: "A", description: "a" }], multiSelect: true, allowCustomAnswer: false },
      ],
    };
    const f = feedOf([snapshot({ items: [q], requests: [request("req4", "user_input", "pending")] })]);
    expect(f.pending).toEqual({
      kind: "question",
      id: "req4",
      questions: [
        { id: "q-color", header: "Demo color", question: "Which color?", options: [{ label: "Red", value: "Red", description: "Use red." }, { label: "Blue", value: "blue", description: "Use blue." }], multiSelect: false, allowCustomAnswer: true },
        { id: "q-many", header: "Extras", question: "Which extras?", options: [{ label: "A", value: "A", description: "a" }], multiSelect: true, allowCustomAnswer: false },
      ],
    });
  });

  test("a request the glasses cannot answer is still pending, as other", () => {
    const f = feedOf([event("runtime-request.updated", request("req5", "auth_refresh", "pending"))]);
    expect(f.pending).toEqual({ kind: "other", id: "req5", requestKind: "auth_refresh" });
  });

  test("the oldest pending request comes first", () => {
    const later = { ...request("late", "command", "pending"), createdAt: "2026-12-07T11:00:00Z" };
    const f = feedOf([event("runtime-request.updated", later), event("runtime-request.updated", request("early", "permission", "pending"))]);
    expect(f.pending?.id).toBe("early");
  });
});

test("every item advances the sequence, unknown events included", () => {
  const f = feedOf([snapshot({}), { kind: "event", sequence: 555, event: { type: "node.updated", payload: {} } }, { kind: "unknown-event", sequence: 556 }]);
  expect(f.sequence).toBe(556);
});

describe("lastTurn, what the digest service reads", () => {
  test("the latest run that left the queue, its request, and the last reply after it", () => {
    const t = lastTurn(decodeThreadItem(snapshot({
      runs: [run("r1", 1, "completed", "m1"), run("r2", 2, "failed", "m2"), run("r3", 3, "queued", "m3")],
      messages: [
        message("m1", "user", "fix the bug", "2026-12-07T10:00:00Z"),
        message("a1", "assistant", "Fixed.", "2026-12-07T10:00:05Z"),
        message("m2", "user", "now bump node", "2026-12-07T10:01:00Z"),
        message("a2", "assistant", "Trying the install.", "2026-12-07T10:01:03Z"),
        message("a3", "assistant", "Install failed on node 24.", "2026-12-07T10:01:09Z"),
        message("m3", "user", "then commit", "2026-12-07T10:01:10Z"),
      ],
    })));
    expect(t).toEqual({ runId: "r2", status: "failed", request: "now bump node", reply: "Install failed on node 24." });
  });

  test("a run with no reply after its request has none, rather than an older run's", () => {
    const t = lastTurn(decodeThreadItem(snapshot({
      runs: [run("r1", 1, "completed", "m1"), run("r2", 2, "failed", "m2")],
      messages: [message("m1", "user", "a", "2026-12-07T10:00:00Z"), message("a1", "assistant", "Done.", "2026-12-07T10:00:05Z"), message("m2", "user", "b", "2026-12-07T10:01:00Z")],
    })));
    expect(t?.reply).toBeNull();
    expect(lastTurn(decodeThreadItem(snapshot({}))))
      .toBeNull();
  });
});

describe("conversation", () => {
  const asked = (n: number, runId: string, createdBy = "user", suffix = "") =>
    ({ id: `iu${n}`, ordinal: n, runId, status: "completed", type: "user_message", messageId: `u${n}`, text: `ask ${n}${suffix}`, inputIntent: "turn_start", createdBy, startedAt: `2026-12-07T10:0${n}:00Z` });
  const answered = (n: number, runId: string, text = `answer ${n}`, streaming = false) =>
    ({ id: `ia${n}`, ordinal: n, runId, status: streaming ? "running" : "completed", type: "assistant_message", messageId: `a${n}`, text, streaming, startedAt: `2026-12-07T10:0${n}:00Z`, completedAt: streaming ? null : `2026-12-07T10:0${n}:30Z` });
  const ids = (f: ThreadFeed) => f.conversation.map((s) => s.id);

  test("the window's messages, oldest first, who sent each, and T3's cursor while it has more", () => {
    const f = feedOf([snapshot({ items: [asked(1, "r1", "user", OLD_HUD_SUFFIXES[0]), tool("c1", 2, { type: "command_execution", input: "ls" }), answered(3, "r1"), asked(4, "r2", "agent")], cursor: "cur-1" })]);
    expect(f.conversation).toEqual([
      { id: "u1", by: "you", text: "ask 1", runId: "r1", at: "2026-12-07T10:01:00Z" },
      { id: "a3", by: "agent", text: "answer 3", runId: "r1", at: "2026-12-07T10:03:30Z" },
      { id: "u4", by: "sent", text: "ask 4", runId: "r2", at: "2026-12-07T10:04:00Z" },
    ]);
    expect(f.older).toBe("cur-1");
    expect(feedOf([snapshot({ items: [asked(1, "r1")] })]).older).toBeNull();
  });

  test("new messages join live, a streaming reply grows with its deltas, and a stale copy never shrinks it", () => {
    let f = feedOf([snapshot({ items: [asked(1, "r1"), answered(2, "r1")] })]);
    f = feedOf([event("turn-item.updated", asked(3, "r2")), event("turn-item.updated", answered(4, "r2", "Hel", true))], f);
    f = feedOf([{ kind: "text-delta", sequence: ++seq, target: "message", id: "a4", offset: 3, chunk: "lo", occurredAt: "", done: true }], f);
    expect(ids(f)).toEqual(["u1", "a2", "u3", "a4"]);
    expect(f.conversation.at(-1)?.text).toBe("Hello");
    f = feedOf([event("turn-item.updated", answered(4, "r2", "Hel", true))], f);
    expect(f.conversation.at(-1)?.text).toBe("Hello");
    f = feedOf([event("turn-item.updated", answered(4, "r2", "Hello there"))], f);
    expect(f.conversation.at(-1)?.text).toBe("Hello there");
  });

  test("a snapshot after a reconnect keeps the held messages older than its window, with their cursor", () => {
    let f = feedOf([snapshot({ items: [asked(1, "r1"), answered(2, "r1"), asked(3, "r2"), answered(4, "r2")], cursor: "old" })]);
    f = feedOf([snapshot({ items: [asked(3, "r2"), answered(4, "r2"), asked(5, "r3"), answered(6, "r3")], cursor: "new" })], f);
    expect(ids(f)).toEqual(["u1", "a2", "u3", "a4", "u5", "a6"]);
    expect(f.older).toBe("old");
  });

  test("a snapshot whose window starts after everything held replaces it, with its own cursor", () => {
    let f = feedOf([snapshot({ items: [asked(1, "r1"), answered(2, "r1")], cursor: "old" })]);
    f = feedOf([snapshot({ items: [asked(7, "r7"), answered(8, "r7")], cursor: "new" })], f);
    expect(ids(f)).toEqual(["u7", "a8"]);
    expect(f.older).toBe("new");
  });

  test("a history page decodes its messages, oldest first, and its cursor while there is more", () => {
    const row = (item: object, position: number) => ({ position, visibility: "local", sourceThreadId: T, sourceItemId: "x", item });
    const page = { snapshotSequence: 1, items: [row(asked(1, "r1"), 0), row(tool("c1", 2, { type: "command_execution", input: "ls" }), 1), row(answered(3, "r1"), 2)], nextCursor: "next", hasMoreHistory: true };
    expect(decodeHistoryPage(page)).toEqual({ said: [expect.objectContaining({ id: "u1" }), expect.objectContaining({ id: "a3", by: "agent" })], older: "next" });
    expect(decodeHistoryPage({ ...page, hasMoreHistory: false })?.older).toBeNull();
    expect(decodeHistoryPage({ nope: true })).toBeNull();
  });
});
