import { describe, expect, test } from "bun:test";
import { emptyFeed } from "../src/t3/feed.ts";
import type { ShellItem, ThreadShell } from "../src/t3/types.ts";
import { compose, emptyOutbox, enqueue, glance, initialWatch, poll, said, step, still, widget, type Alert } from "./core.ts";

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
  const alert = (threadId: string, moment: Alert["moment"] = "finished"): Alert => ({ threadId, moment, name: threadId, key: `${threadId}:${moment}` });

  test("an empty outbox has nothing available", () => {
    expect(poll(emptyOutbox(), []).reply).toEqual({ notification: { available: false } });
  });

  test("offers the same card until it is acknowledged, then clears it", () => {
    const outbox = enqueue(emptyOutbox(), alert("a"), push("+ web: fix login"));
    const first = poll(outbox, []);
    const again = poll(first.outbox, []);
    expect(again.reply).toEqual(first.reply);
    if (!first.reply.notification.available) throw new Error("expected a card");
    expect(first.reply.notification.title).toBe("+ web: fix login");
    expect(poll(again.outbox, [first.reply.notification.id]).reply.notification.available).toBe(false);
  });

  test("several pending alerts become one card; a late arrival waits for the next poll", () => {
    let outbox = enqueue(enqueue(emptyOutbox(), alert("a"), push("+ web: a")), alert("b", "failed"), push("x api: b"));
    const first = poll(outbox, []);
    if (!first.reply.notification.available) throw new Error("expected a card");
    expect(first.reply.notification.title).toBe("2 threads need a look");
    expect(first.reply.notification.description).toBe("+ web: a\n+ web: a done\nx api: b\nx api: b done");
    outbox = enqueue(first.outbox, alert("c", "asking"), push("? docs: c"));
    const next = poll(outbox, [first.reply.notification.id]).reply;
    if (!next.notification.available) throw new Error("expected a card");
    expect([next.notification.title, next.notification.id === first.reply.notification.id]).toEqual(["? docs: c", false]);
  });

  test("a thread's newer alert replaces its older one", () => {
    const outbox = enqueue(enqueue(emptyOutbox(), alert("a", "asking"), push("? web: a")), alert("a"), push("+ web: a"));
    expect(widget(outbox)).toBe("1 to look at");
    const r = poll(outbox, []).reply;
    expect(r.notification.available && r.notification.title).toBe("+ web: a");
  });

  test("an alert leaves once its thread no longer waits: settled, archived or working again", () => {
    let watch = initialWatch();
    watch = step(watch, [snapshot(thread(), thread({ id: "t2" }), thread({ id: "t3" }), thread({ id: "t4" }))]).watch;
    const finish = (id: string) => thread({ id, status: "completed", unseen: "finished", latestRunCompletedAt: "2026-12-08T00:01:00Z" });
    const r = step(watch, ["t1", "t2", "t3", "t4"].map((id) => updated(finish(id))));
    let outbox = emptyOutbox();
    for (const a of r.alerts) outbox = enqueue(outbox, a, push(a.name));
    expect(widget(outbox)).toBe("4 to look at");
    const later = step(r.watch, [
      updated({ ...finish("t1"), settledAt: "2026-12-08T00:02:00Z" }),
      updated({ ...finish("t2"), archivedAt: "2026-12-08T00:02:00Z" }),
      updated(thread({ id: "t3", status: "running" })),
    ]).watch;
    outbox = still(outbox, new Map([["home", later]]), Date.parse("2026-12-08T00:03:00Z"));
    expect(widget(outbox)).toBe("1 to look at");
    const card = poll(outbox, []).reply;
    expect(card.notification.available && card.notification.title).toBe("web: demo: fix login");
    expect(widget(still(outbox, new Map([["home", step(later, [updated({ ...finish("t4"), settledAt: "2026-12-08T00:04:00Z" })]).watch]]), Date.parse("2026-12-08T00:05:00Z")))).toBe("All clear");
  });
});

describe("machines", () => {
  const BOB = { id: "home", label: "bob" };
  const LAPTOP = { id: "env-laptop", label: "elitebook" };
  const finishedAt = (t: ThreadShell, at: string) => ({ ...t, status: "completed" as const, updatedAt: at, latestRunCompletedAt: at });

  test("each machine's watch alerts for its own threads, and the push names the machine", () => {
    const bob = step(initialWatch(), [snapshot(thread())], "", BOB).watch;
    const laptop = step(initialWatch(), [snapshot(thread())], "", LAPTOP).watch;
    const r = step(laptop, [updated(finishedAt(thread(), "2026-12-08T00:01:00Z"))], "", LAPTOP);
    expect(r.alerts.map((a) => [a.threadId, a.moment, a.machine?.label])).toEqual([["t1", "finished", "elitebook"]]);
    expect(compose(r.alerts[0]!, { reply: "HUD: Login fixed.", question: null }).title).toBe("+ web: demo: fix login  elitebook");
    expect(step(bob, [], "", BOB).alerts).toEqual([]);
  });

  test("a long name gives way so the machine always shows", () => {
    const alert: Alert = { threadId: "t1", moment: "failed", name: `web: ${"a very long thread title ".repeat(4)}`, key: "k", machine: LAPTOP };
    const title = compose(alert, { reply: null, question: null }).title;
    expect(title.length).toBeLessThanOrEqual(60);
    expect(title.endsWith("...  elitebook")).toBe(true);
  });

  test("the same thread id on two machines is two alerts, each kept by its own machine's shell", () => {
    const t = finishedAt(thread({ unseen: "finished", lastVisitedAt: "2026-12-08T00:00:00Z" }), "2026-12-08T00:01:00Z");
    const bob = step(step(initialWatch(), [snapshot(thread())], "", BOB).watch, [updated(t)], "", BOB);
    const laptop = step(step(initialWatch(), [snapshot(thread())], "", LAPTOP).watch, [updated(t)], "", LAPTOP);
    let outbox = emptyOutbox();
    for (const a of [...bob.alerts, ...laptop.alerts]) outbox = enqueue(outbox, a, compose(a, { reply: null, question: null }));
    expect(outbox.pending.map((p) => p.machine)).toEqual(["home", "env-laptop"]);
    const settled = step(laptop.watch, [updated({ ...t, settledAt: "2026-12-08T00:02:00Z" })], "", LAPTOP).watch;
    const kept = still(outbox, new Map([["home", bob.watch], ["env-laptop", settled]]), Date.parse("2026-12-08T00:03:00Z"));
    expect(kept.pending.map((p) => p.machine)).toEqual(["home"]);
  });
});
