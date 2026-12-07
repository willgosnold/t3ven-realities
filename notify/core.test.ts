import { describe, expect, test } from "bun:test";
import { emptyFeed } from "../src/t3/feed.ts";
import type { ShellItem, ThreadShell } from "../src/t3/types.ts";
import { compose, emptyOutbox, enqueue, glance, initialWatch, poll, said, step, type Alert } from "./core.ts";

const thread = (over: Partial<ThreadShell> = {}): ThreadShell => ({
  id: "t1",
  projectId: "p1",
  title: "demo: fix login",
  status: "running",
  pendingRuntimeRequest: null,
  lastError: null,
  updatedAt: "2026-12-08T00:00:00Z",
  settledAt: null,
  settledOverride: null,
  archivedAt: null,
  parentThreadId: null,
  ...over,
});

const snapshot = (...threads: ThreadShell[]): ShellItem => ({
  kind: "snapshot",
  snapshotSequence: 1,
  threads,
  archivedThreads: [],
  projects: [{ id: "p1", title: "web" }],
  enrichment: false,
});

let seq = 1;
const updated = (t: ThreadShell): ShellItem => ({ kind: "thread.updated", sequence: ++seq, location: "active", thread: t });

function run(...batches: ShellItem[][]) {
  let watch = initialWatch();
  const out: Alert[] = [];
  for (const items of batches) {
    const r = step(watch, items);
    watch = r.watch;
    out.push(...r.alerts);
  }
  return out;
}

describe("step", () => {
  test("the first snapshot seeds and alerts nothing", () => {
    expect(run([snapshot(thread({ status: "completed" }), thread({ id: "t2", status: "failed" }))])).toEqual([]);
  });

  test("running to completed is finished, once, with the project name", () => {
    const done = thread({ status: "completed", updatedAt: "2026-12-08T00:01:00Z" });
    const alerts = run([snapshot(thread())], [updated(done)], [updated(done)]);
    expect(alerts.map((a) => [a.moment, a.name])).toEqual([["finished", "web: demo: fix login"]]);
  });

  test("failed, a question and an approval each alert", () => {
    const alerts = run(
      [snapshot(thread(), thread({ id: "t2" }), thread({ id: "t3" }))],
      [updated(thread({ status: "failed" }))],
      [updated(thread({ id: "t2", pendingRuntimeRequest: { id: "r1", kind: "user_input", blocking: true } }))],
      [updated(thread({ id: "t3", pendingRuntimeRequest: { id: "r2", kind: "command", blocking: true } }))],
    );
    expect(alerts.map((a) => a.moment)).toEqual(["failed", "asking", "approval"]);
  });

  test("a reconnect snapshot alerts what changed while away and nothing else", () => {
    const alerts = run(
      [snapshot(thread(), thread({ id: "t2", status: "completed" }))],
      [snapshot(thread({ status: "completed" }), thread({ id: "t2", status: "completed" }))],
    );
    expect(alerts.map((a) => a.threadId)).toEqual(["t1"]);
  });

  test("a partial project refresh keeps earlier project names", () => {
    const refresh: ShellItem = { kind: "snapshot", snapshotSequence: 0, threads: [], archivedThreads: [], projects: [{ id: "p2", title: "api" }], enrichment: true };
    const alerts = run([snapshot(thread())], [refresh], [updated(thread({ status: "completed" }))]);
    expect(alerts.map((a) => a.name)).toEqual(["web: demo: fix login"]);
  });

  test("subagent threads and threads outside the prefix stay quiet", () => {
    let watch = initialWatch();
    watch = step(watch, [snapshot(thread(), thread({ id: "t2", title: "other", }), thread({ id: "t3", parentThreadId: "t1" }))]).watch;
    const r = step(watch, [
      updated(thread({ status: "completed" })),
      updated(thread({ id: "t2", title: "other", status: "completed" })),
      updated(thread({ id: "t3", parentThreadId: "t1", status: "completed" })),
    ], "demo:");
    expect(r.alerts.map((a) => a.threadId)).toEqual(["t1"]);
  });
});

describe("glance", () => {
  test("prefers the HUD block, up to four lines, without markdown", () => {
    const reply = "I looked around.\n\nHUD: **Fixed** the oauth redirect\nTests pass\nPushed to main\nPR #12\nextra\n\nMore detail.";
    expect(glance(reply)).toBe("Fixed the oauth redirect\nTests pass\nPushed to main\nPR #12");
  });

  test("falls back to the first line", () => {
    expect(glance("\n# Done — all green\nsecond")).toBe("Done - all green");
  });
});

describe("compose", () => {
  const alert = (moment: Alert["moment"]): Alert => ({ threadId: "t1", moment, name: "web: fix login", key: "k" });

  test("a finished thread leads with + and its glance", () => {
    expect(compose(alert("finished"), { reply: "HUD: Login fixed.", question: null })).toEqual({
      title: "+ web: fix login",
      message: "Login fixed.",
      tags: ["finished"],
      priority: 3,
    });
  });

  test("a question carries the question, urgently", () => {
    const push = compose(alert("asking"), { reply: "Earlier text", question: "Squash the migrations?" });
    expect([push.title, push.message, push.priority]).toEqual(["? web: fix login", "Squash the migrations?", 4]);
  });

  test("no text falls back to a plain sentence", () => {
    expect(compose(alert("failed"), { reply: null, question: null }).message).toBe("Failed.");
  });
});

describe("said", () => {
  test("reads the feed's reply and the first open question", () => {
    const feed = {
      ...emptyFeed("t1"),
      reply: { messageId: "m1", text: "new", streaming: false, createdAt: "" },
      pending: {
        kind: "question" as const,
        id: "r1",
        questions: [{ id: "q1", header: "Pick", question: "Which one?", options: [], multiSelect: false, allowCustomAnswer: true }],
      },
    };
    expect(said(feed)).toEqual({ reply: "new", question: "Which one?" });
    expect(said(emptyFeed("t1"))).toEqual({ reply: null, question: null });
  });
});

describe("poll", () => {
  const push = (title: string) => ({ title, message: `${title} done\nmore`, tags: [], priority: 3 as const });

  test("an empty outbox has nothing available", () => {
    expect(poll(emptyOutbox(), []).reply).toEqual({ notification: { available: false } });
  });

  test("offers the same card until it is acknowledged, then clears it", () => {
    const outbox = enqueue(emptyOutbox(), "a", push("+ web: fix login"));
    const first = poll(outbox, []);
    const again = poll(first.outbox, []);
    expect(again.reply).toEqual(first.reply);
    if (!first.reply.notification.available) throw new Error("expected a card");
    expect(first.reply.notification.title).toBe("+ web: fix login");
    expect(poll(again.outbox, [first.reply.notification.id]).reply.notification.available).toBe(false);
  });

  test("several pending alerts become one card; a late arrival waits for the next poll", () => {
    let outbox = enqueue(enqueue(emptyOutbox(), "a", push("+ web: a")), "b", push("x api: b"));
    const first = poll(outbox, []);
    if (!first.reply.notification.available) throw new Error("expected a card");
    expect(first.reply.notification.title).toBe("2 threads need a look");
    expect(first.reply.notification.description).toBe("+ web: a\n+ web: a done\nx api: b\nx api: b done");
    outbox = enqueue(first.outbox, "c", push("? docs: c"));
    const next = poll(outbox, [first.reply.notification.id]).reply;
    if (!next.notification.available) throw new Error("expected a card");
    expect([next.notification.title, next.notification.id === first.reply.notification.id]).toEqual(["? docs: c", false]);
  });
});
