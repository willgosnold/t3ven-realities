import { afterEach, expect, test } from "bun:test";
import { connectT3, type T3Client } from "../src/t3/client.ts";
import { answerQuestion, interrupt, launchThread, markUnread, markVisited, respondToApproval, settleThread, snoozeThread } from "../src/t3/commands.ts";
import { suggestionFor } from "../src/t3/suggestion.ts";
import type { Suggestion, ThreadFeed, ThreadShell } from "../src/t3/types.ts";
import { extractHud, withHudSuffix } from "../src/t3po/hud.ts";
import { ensureT3po } from "../src/t3po/t3po.ts";
import { t3Cleanup, t3Transcriber } from "../src/t3/speech.ts";
import { startFakeT3, VOICE_CLEANED, VOICE_SAID, type FakeT3 } from "./fake-t3.ts";

let fake: FakeT3;
let client: T3Client;
let shell: Map<string, ThreadShell>;
afterEach(() => {
  client?.close();
  fake?.stop();
});

async function boot(scenario: string) {
  fake = startFakeT3(scenario, { speed: 0.02 });
  await fake.ready;
  shell = new Map();
  let live!: () => void;
  const synced = new Promise<void>((r) => (live = r));
  client = connectT3({
    origin: fake.origin,
    token: "fake",
    onStatus() {},
    onShellItems(items) {
      for (const i of items) {
        if (i.kind === "snapshot") i.threads.forEach((t) => shell.set(t.id, t));
        if (i.kind === "thread.updated" && i.location === "active") shell.set(i.thread.id, i.thread);
        if (i.kind === "synchronized") live();
      }
    },
  });
  await synced;
}

const until = async <T>(read: () => T | null | undefined | false, ms = 5000): Promise<T> => {
  const end = Date.now() + ms;
  for (;;) {
    const v = read();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out");
    await Bun.sleep(5);
  }
};

function feedOf(threadId: string) {
  let feed: ThreadFeed | null = null;
  client.subscribeThread(threadId, (f) => (feed = f));
  return (check: (f: ThreadFeed) => boolean) => until(() => feed && feed.synchronized && check(feed) && feed);
}

test("the shell holds a thread in every state the HUD shows", async () => {
  await boot("all");
  await until(() => shell.size >= 6);
  const row = (id: string) => shell.get(id)!;
  expect(row("fake-question").pendingRuntimeRequest?.kind).toBe("user_input");
  expect(row("fake-finished")).toMatchObject({ status: "completed", unseen: "finished" });
  expect(row("fake-seen")).toMatchObject({ status: "completed", unseen: null });
  expect(row("fake-failure")).toMatchObject({ status: "failed", unseen: "failed", lastError: "pnpm install failed: engine node>=24 not satisfied" });
  expect(row("fake-streaming").status).toBe("running");
  expect(row("fake-approval").pendingRuntimeRequest?.kind).toBe("command");
  const working = row("fake-working");
  expect(working.status).toBe("running");
  const latest = Math.max(...[...shell.values()].map((t) => Date.parse(t.updatedAt)));
  expect(latest - Date.parse(working.latestRunStartedAt!)).toBeGreaterThanOrEqual(19 * 60_000);
});

test("question: answering with an option resumes the thread to its reply", async () => {
  await boot("question");
  const feed = feedOf("fake-question");
  const asking = await feed((f) => f.pending?.kind === "question");
  const p = asking.pending as Extract<ThreadFeed["pending"], { kind: "question" }>;
  expect(p.questions[0]!.options.map((o) => o.label)).toEqual(["Squash", "Keep separate"]);
  await client.run(answerQuestion("fake-question", p.id, { squash: "Squash" }));
  const done = await feed((f) => f.status === "completed");
  expect(done.pending).toBeNull();
  expect(done.reply?.text).toContain("Your answer: Squash.");
  expect(shell.get("fake-question")!.pendingRuntimeRequest).toBeNull();
});

test("streaming: the ticker moves, and a message steers the running turn", async () => {
  await boot("streaming");
  const feed = feedOf("fake-streaming");
  await feed((f) => f.activity.some((a) => a.label === "Edit billing/invoice.ts"));
  const sent = await client.sendMessage({ threadId: "fake-streaming", text: "skip the refund module" });
  expect(sent.delivery).toBe("steered");
  const done = await feed((f) => f.status === "completed" && f.reply?.streaming === false);
  expect(done.activity.some((a) => a.label === "You: skip the refund module")).toBe(true);
  expect(done.reply?.text).toContain("Doing this instead: skip the refund module");
});

test("streaming: a steer from the glasses is echoed without its HUD suffix, so the reply's HUD block is the real one", async () => {
  await boot("streaming");
  const feed = feedOf("fake-streaming");
  await feed((f) => f.activity.some((a) => a.label === "Edit billing/invoice.ts"));
  await client.sendMessage({ threadId: "fake-streaming", text: withHudSuffix("skip the refund module") });
  const done = await feed((f) => f.status === "completed" && f.reply?.streaming === false);
  expect(extractHud(done.reply!.text).hud?.[0]).toBe("changed course.");
});

test("streaming: a queued message waits, and a stop holds it", async () => {
  await boot("streaming");
  const feed = feedOf("fake-streaming");
  await feed((f) => f.status === "running");
  expect((await client.sendMessage({ threadId: "fake-streaming", text: "then commit", mode: "queue" })).delivery).toBe("queued");
  await client.run(interrupt("fake-streaming"));
  const stopped = await feed((f) => f.status === "interrupted");
  expect(stopped.queued).toBe(1);
  expect(stopped.activeRunId).toBeNull();
});

test("finished: a visit clears unseen and mark-unread brings it back", async () => {
  await boot("finished");
  const row = await until(() => shell.get("fake-finished"));
  expect(row.unseen).toBe("finished");
  expect((await client.readThread("fake-finished")).reply?.text).toStartWith("HUD: redirect loop fixed.");
  await client.run(markVisited("fake-finished", row.updatedAt));
  await until(() => shell.get("fake-finished")!.unseen === null);
  await client.run(markUnread("fake-finished"));
  await until(() => shell.get("fake-finished")!.unseen === "finished");
});

test("finished: snooze and settle show in the shell as T3 Code shows them, and a message ends both", async () => {
  await boot("finished");
  await until(() => shell.get("fake-seen"));
  await client.run(snoozeThread("fake-finished", "2027-01-01T09:00:00.000Z"));
  await until(() => shell.get("fake-finished")!.snoozedUntil === "2027-01-01T09:00:00.000Z" && shell.get("fake-finished")!.snoozedAt);
  await client.run(settleThread("fake-seen"));
  await until(() => shell.get("fake-seen")!.settledOverride === "settled");
  await client.sendMessage({ threadId: "fake-seen", text: "one more thing" });
  await until(() => shell.get("fake-seen")!.settledOverride === null);
});

test("suggestion: a completed run offers its next message, and the run it starts makes it stale", async () => {
  await boot("suggestion");
  let got: Suggestion | null = null;
  client.subscribeSuggestion("fake-suggest", (v) => (got = v));
  const offered = await until(() => shell.get("fake-suggest") && suggestionFor(shell.get("fake-suggest")!, got));
  expect(offered).toBe("commit this");
  await client.sendMessage({ threadId: "fake-suggest", text: offered });
  await until(() => shell.get("fake-suggest")?.status === "completed" && shell.get("fake-suggest")!.latestRunId !== got!.runId);
  expect(suggestionFor(shell.get("fake-suggest")!, got)).toBeNull();
});

test("facts: a thread carries its PR, and Merge it from the glasses merges it", async () => {
  await boot("facts");
  await until(() => shell.get("fake-red"));
  expect(shell.get("fake-green")!.pullRequest).toEqual({ number: 12, state: "open", checks: "passing", diff: { additions: 120, deletions: 30, files: 4 } });
  expect(shell.get("fake-red")!.pullRequest).toMatchObject({ number: 31, checks: "failing" });
  await client.sendMessage({ threadId: "fake-green", text: withHudSuffix("Merge it") });
  await until(() => shell.get("fake-green")!.pullRequest?.state === "merged" && shell.get("fake-green")!.status === "completed");
});

test("the phone's session check finds a live session", async () => {
  await boot("failure");
  const res = await fetch(`${fake.origin}/api/auth/session`, { headers: { authorization: "Bearer fake" } });
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ authenticated: true, sessionId: "fake-session" });
});

test("approval: accepting runs the command and completes", async () => {
  await boot("approval");
  const feed = feedOf("fake-approval");
  const asking = await feed((f) => f.pending?.kind === "approval");
  expect(asking.pending).toMatchObject({ requestKind: "command", command: "pnpm db:migrate --env staging" });
  await client.run(respondToApproval("fake-approval", asking.pending!.id, "accept"));
  const done = await feed((f) => f.status === "completed");
  expect(done.activity.at(-1)).toMatchObject({ label: "Run: pnpm db:migrate --env staging", state: "done" });
});

test("launch and projects", async () => {
  await boot("failure");
  expect((await client.listProjects()).map((p) => p.title)).toEqual(["api", "web", "docs", "infra"]);
  const { threadId } = (await client.run(launchThread({ projectId: "proj-web", title: "new work", text: "add dark mode", model: { instanceId: "claudeAgent", model: "claude-haiku-5-5" }, runtimeMode: "full-access" }))) as { threadId: string };
  const done = await feedOf(threadId)((f) => f.status === "completed");
  expect(done.reply?.text).toContain("You asked: add dark mode");
});

test("T-3PO: made once in the scratch project and found by its tag after that", async () => {
  await boot("finished");
  const first = await ensureT3po(client, { threads: shell.values() });
  expect(first.created).toBe(true);
  const row = await until(() => shell.get(first.threadId)?.tags?.length && shell.get(first.threadId));
  expect(row).toMatchObject({ projectId: "proj-scratch", title: "T-3PO", tags: ["T-3PO"] });
  expect(await ensureT3po(client, { threads: shell.values() })).toEqual({ threadId: first.threadId, created: false });
});

test("T-3PO's first turn, its standing instructions, launches nothing", async () => {
  await boot("finished");
  const before = shell.size;
  const { threadId } = await ensureT3po(client, { threads: shell.values() });
  await feedOf(threadId)((f) => f.status === "completed");
  await Bun.sleep(50);
  expect(shell.size).toBe(before + 1);
});

test("a new thread's first message marks it read, as T3 does, so its finish shows unseen", async () => {
  await boot("failure");
  const { threadId } = (await client.run(launchThread({ projectId: "proj-web", title: "new work", text: "add dark mode", model: { instanceId: "claudeAgent", model: "claude-haiku-5-5" }, runtimeMode: "full-access" }))) as { threadId: string };
  const row = await until(() => shell.get(threadId)?.status === "completed" && shell.get(threadId));
  expect(row.lastVisitedAt).not.toBeNull();
  expect(row.unseen).toBe("finished");
});

test("T-3PO's first words, queued behind its instructions turn, start the work they ask for", async () => {
  await boot("finished");
  const { threadId } = await ensureT3po(client, { threads: shell.values() });
  const before = shell.size;
  await client.sendMessage({ threadId, text: "Start a new thread in web and fix the oauth redirect.", mode: "queue" });
  await until(() => shell.size === before + 1, 5000);
  expect([...shell.values()].some((t) => t.title === "fix the oauth redirect")).toBe(true);
});

test("speech: loud audio writes the scripted words, finish sends them, and the cleanup tidies them", async () => {
  fake = startFakeT3("working", { speed: 0.02 });
  await fake.ready;
  const loud = new Uint8Array(3200);
  const v = new DataView(loud.buffer);
  for (let i = 0; i < 1600; i++) v.setInt16(i * 2, i % 2 ? 8000 : -8000, true);
  const partials: string[] = [];
  const heard: string[] = [];
  const session = t3Transcriber({ origin: fake.origin, token: "fake", correct: t3Cleanup({ origin: fake.origin, token: "fake" }) }).open({
    revise: true,
    onPartial: (t) => partials.push(t),
    onFinal: (t) => heard.push(`final ${t}`),
    onRevised: (t) => heard.push(`revised ${t}`),
  });
  for (let i = 0; i < 10; i++) session.push(loud);
  await new Promise((r) => setTimeout(r, 100));
  expect(await session.end()).toEqual({ text: VOICE_SAID });
  await new Promise((r) => setTimeout(r, 100));
  expect(partials.at(-1)).toBe("run the tests again"); // a word per 250 ms of a loud second
  expect(heard).toEqual([`final ${VOICE_SAID}`, `revised ${VOICE_CLEANED}`]);
});
