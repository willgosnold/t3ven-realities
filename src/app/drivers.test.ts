import { expect, test } from "bun:test";
import type { Destination, Msg } from "../hud/state.ts";
import type { T3Client } from "../t3/client.ts";
import type { Sent } from "../hud/phrases.ts";
import type { SendMessageInput, T3Request } from "../t3/commands.ts";
import type { Delivery, ThreadShell } from "../t3/types.ts";
import { createDrivers, run } from "./drivers.ts";
import type { Streams } from "../surface/surface.ts";

const t3po = (id: string): ThreadShell => ({
  id, projectId: "scratch", title: "T-3PO", status: "idle", pendingRuntimeRequest: null, lastError: null,
  updatedAt: "2026-12-01T00:00:00.000Z", settledAt: null, settledOverride: null, archivedAt: null, parentThreadId: null, tags: ["T-3PO"],
});

/** Runs one `say` against a client that records what reaches T3, and returns that and the msgs dispatched back. */
async function say(to: Destination, text: string, opts: { threads?: ThreadShell[]; delivery?: Delivery; fail?: boolean; offered?: true } = {}) {
  const sent: SendMessageInput[] = [];
  const runs: T3Request[] = [];
  const launched: Record<string, unknown>[] = [];
  const msgs: Msg[] = [];
  const learned: Sent[] = [];
  const client = {
    async sendMessage(input: SendMessageInput) {
      if (opts.fail) throw new Error("offline");
      sent.push(input);
      return { messageId: "m1", delivery: opts.delivery ?? "started" };
    },
    async run(request: T3Request) {
      runs.push(request);
      return {};
    },
    async ensureScratch() {
      return "scratch";
    },
    async launchThread(payload: Record<string, unknown>) {
      launched.push(payload);
      return { threadId: "t3po-new" };
    },
    async dispatch() {
      return {};
    },
  } as unknown as T3Client;
  const drivers = createDrivers({
    digests: { watch: () => () => {}, reset() {} },
    autoSend: false,
    exit: () => {},
    client,
    dispatch: (msg) => msgs.push(msg),
    learn: (s) => learned.push(s),
    log: () => {},
    mic: async () => true,
    streams: {} as Streams,
    threads: () => opts.threads ?? [],
    t3poName: "T-3PO",
    ear: () => null,
    transcriber: () => ({ open: () => { throw new Error("no ear in this test"); } }),
  });
  run(drivers, { type: "say", to, text, ...(opts.offered && { offered: true as const }) });
  await new Promise((r) => setTimeout(r, 10));
  return { sent, runs, launched, msgs, learned };
}

const notices = (msgs: Msg[]) => msgs.flatMap((m) => (m.type === "notice" ? [m.text] : []));

test("to a thread: the words as said, nothing added, in auto mode, and the strip says how it landed", async () => {
  const out = await say({ kind: "thread", threadId: "a" }, "Run the tests", { delivery: "steered" });
  expect(out.sent).toEqual([{ threadId: "a", text: "Run the tests", mode: "auto" }]);
  expect(notices(out.msgs)).toEqual(["Steered"]);
});

test("words to a thread count toward Quick reply's phrases, in the situation the thread was in; to T-3PO or a question, not", async () => {
  const failedThread = { ...t3po("a"), title: "a", tags: [], status: "failed" as const };
  const out = await say({ kind: "thread", threadId: "a" }, "show me the error", { threads: [failedThread] });
  expect(out.learned).toEqual([{ id: "m1", threadId: "a", text: "show me the error", situation: "failed", at: expect.any(String) }]);
  expect((await say({ kind: "t3po" }, "start a thread", { threads: [t3po("t3po-1")] })).learned).toEqual([]);
  expect((await say({ kind: "answer", threadId: "a", requestId: "q", questionId: "w" }, "squash")).learned).toEqual([]);
});

test("words a row offered teach no phrase: the suggestion, a facts row, a default or a learned phrase", async () => {
  const out = await say({ kind: "thread", threadId: "a" }, "Merge it", { threads: [{ ...t3po("a"), title: "a", tags: [] }], offered: true });
  expect(out.sent).toEqual([{ threadId: "a", text: "Merge it", mode: "auto" }]);
  expect(out.learned).toEqual([]);
});

test("to T-3PO when it exists: straight to that thread", async () => {
  const out = await say({ kind: "t3po" }, "what is a rebase?", { threads: [t3po("t3po-1")], delivery: "started" });
  expect(out.launched).toEqual([]);
  expect(out.sent).toEqual([{ threadId: "t3po-1", text: "what is a rebase?", mode: "auto" }]);
  expect(notices(out.msgs)).toEqual(["Started"]);
});

test("to T-3PO when there is none: creates it, then queues the words behind its first turn", async () => {
  const out = await say({ kind: "t3po" }, "what is a rebase?", { delivery: "queued" });
  expect(out.launched).toHaveLength(1);
  expect(out.launched[0]).toMatchObject({ projectId: "scratch", title: "T-3PO" });
  expect(out.sent).toEqual([{ threadId: "t3po-new", text: "what is a rebase?", mode: "queue" }]);
  expect(notices(out.msgs)).toEqual(["Queued"]);
});

test("to a question: the words are the answer, as they were said", async () => {
  const out = await say({ kind: "answer", threadId: "a", requestId: "q1", questionId: "which" }, "keep them separate");
  expect(out.sent).toEqual([]);
  expect(out.runs.map((r) => r.payload)).toEqual([
    expect.objectContaining({ type: "runtime-request.respond", threadId: "a", requestId: "q1", answers: { which: "keep them separate" } }),
  ]);
});

test("a send that fails says so in the strip", async () => {
  const out = await say({ kind: "thread", threadId: "a" }, "Continue", { fail: true });
  expect(notices(out.msgs)).toEqual(["Send failed"]);
});

test("an approval goes out as T3 Code's respond command, and one T3 refuses says so in the strip", async () => {
  const runs: T3Request[] = [];
  const msgs: Msg[] = [];
  const client = {
    async run(request: T3Request) {
      runs.push(request);
      throw new Error("no such pending request");
    },
  } as unknown as T3Client;
  const drivers = createDrivers({
    digests: { watch: () => () => {}, reset() {} },
    autoSend: false, exit: () => {}, client, dispatch: (msg) => msgs.push(msg), log: () => {},
    mic: async () => true, streams: {} as Streams, threads: () => [], t3poName: "T-3PO",
    ear: () => null,
    transcriber: () => ({ open: () => { throw new Error("no ear in this test"); } }),
  });
  run(drivers, { type: "t3.respond", threadId: "a", requestId: "r", decision: "accept" });
  await new Promise((r) => setTimeout(r, 10));
  expect(runs.map((r) => r.payload)).toEqual([expect.objectContaining({ type: "runtime-request.respond", threadId: "a", requestId: "r", decision: "accept" })]);
  expect(msgs).toEqual([{ type: "notice", text: "Answer failed" }]);
});

test("undo tells the loop the titles it undid, so T-3PO's card can say so", async () => {
  const t3 = { ...t3po("t3po"), status: "completed" as const, latestRunStartedAt: "2026-12-01T00:00:00.000Z", latestRunCompletedAt: "2026-12-01T00:02:00.000Z" };
  const child: ThreadShell = { ...t3po("child"), tags: [], title: "fix the oauth redirect", status: "running", createdAt: "2026-12-01T00:01:00.000Z" };
  const msgs: Msg[] = [];
  const client = {
    get: async () => ({ items: [{ item: { type: "user_message", senderThreadId: "t3po" } }] }),
    run: async () => ({}),
  } as unknown as T3Client;
  const drivers = createDrivers({
    digests: { watch: () => () => {}, reset() {} }, autoSend: false, exit: () => {}, client, dispatch: (msg) => msgs.push(msg), log: () => {}, mic: async () => true,
    streams: {} as Streams, threads: () => [t3, child], t3poName: "T-3PO",
    ear: () => null,
    transcriber: () => ({ open: () => { throw new Error("no ear in this test"); } }),
  });
  run(drivers, { type: "t3po.undo", threadId: "t3po" });
  await new Promise((r) => setTimeout(r, 10));
  expect(msgs).toEqual([{ type: "t3po.undone", threadId: "t3po", titles: ["fix the oauth redirect"] }]);
});

test("a watched digest comes back as a msg, and the watch stops when the kernel cancels it", async () => {
  const msgs: Msg[] = [];
  let stopped = 0;
  const digest = { threadId: "a", runId: "r1", lines: ["Rate limit added"], source: "model" as const };
  const drivers = createDrivers({
    digests: { watch: (_id, fn) => (fn(digest), () => void stopped++), reset() {} },
    autoSend: false, exit: () => {}, client: {} as T3Client, dispatch: (msg) => msgs.push(msg), log: () => {},
    mic: async () => true, streams: {} as Streams, threads: () => [], t3poName: "T-3PO",
    ear: () => null,
    transcriber: () => ({ open: () => { throw new Error("no ear in this test"); } }),
  });
  run(drivers, { type: "digest.watch", threadId: "a", machine: "home" });
  run(drivers, { type: "cancel", effect: { type: "digest.watch", threadId: "a", machine: "home" } });
  expect(msgs).toEqual([{ type: "digest", digest }]);
  expect(stopped).toBe(1);
});

test("machines: words, reads and stops go to the client of the thread's machine, and every thread watches its digest on its machine", async () => {
  const reached: string[] = [];
  const clientOf = (name: string) =>
    ({
      async sendMessage(input: SendMessageInput) {
        reached.push(`${name} send ${input.threadId}`);
        return { messageId: "m1", delivery: "steered" };
      },
      async run(request: T3Request) {
        reached.push(`${name} ${request.payload && (request.payload as { type?: string }).type} ${(request.payload as { threadId?: string }).threadId}`);
        return {};
      },
    }) as unknown as T3Client;
  const home = clientOf("bob");
  const laptop = clientOf("laptop");
  const watched: string[] = [];
  const drivers = createDrivers({
    digests: { watch: (id, _fn, machine) => (watched.push(`${machine}/${id}`), () => {}), reset() {} },
    autoSend: false,
    exit: () => {},
    client: home,
    clientFor: (id) => (id.startsWith("l") ? laptop : home),
    atHome: (id) => !id.startsWith("l"),
    dispatch: () => {},
    log: () => {},
    mic: async () => true,
    streams: {} as Streams,
    threads: () => [],
    t3poName: "T-3PO",
    ear: () => null,
    transcriber: () => null,
  });
  run(drivers, { type: "say", to: { kind: "thread", threadId: "l1" }, text: "Ship it" });
  run(drivers, { type: "say", to: { kind: "thread", threadId: "b1" }, text: "Ship it" });
  run(drivers, { type: "t3.interrupt", threadId: "l1" });
  run(drivers, { type: "digest.watch", threadId: "l1", machine: "env-laptop" });
  run(drivers, { type: "digest.watch", threadId: "b1", machine: "home" });
  await new Promise((r) => setTimeout(r, 10));
  expect(reached.sort()).toEqual(["bob send b1", "laptop send l1", "laptop thread.stop l1"]);
  expect(watched).toEqual(["env-laptop/l1", "home/b1"]);
});

test("machines: an action on a machine that is away fails in the strip, and nothing throws", async () => {
  const msgs: Msg[] = [];
  const drivers = createDrivers({
    digests: { watch: () => () => {}, reset() {} },
    autoSend: false,
    exit: () => {},
    client: {} as T3Client,
    clientFor: () => {
      throw new Error("elitebook is asleep");
    },
    dispatch: (m) => msgs.push(m),
    log: () => {},
    mic: async () => true,
    streams: {} as Streams,
    threads: () => [],
    t3poName: "T-3PO",
    ear: () => null,
    transcriber: () => null,
  });
  run(drivers, { type: "t3.settle", threadId: "l1" });
  await new Promise((r) => setTimeout(r, 10));
  expect(msgs).toEqual([{ type: "away.undo", threadId: "l1" }, { type: "notice", text: "Settle failed" }]);
});

test("machines: the reader's history read goes to the thread's own machine, and a read that fails comes back as no page", async () => {
  const reached: string[] = [];
  const page = { said: [], older: null };
  const clientOf = (name: string) =>
    ({
      async readHistory(threadId: string, cursor: string) {
        reached.push(`${name} ${threadId} ${cursor}`);
        if (cursor === "bad") throw new Error("T3 answered 500");
        return page;
      },
    }) as unknown as T3Client;
  const msgs: Msg[] = [];
  const drivers = createDrivers({
    digests: { watch: () => () => {}, reset() {} },
    autoSend: false,
    exit: () => {},
    client: clientOf("bob"),
    clientFor: (id) => clientOf(id.startsWith("l") ? "laptop" : "bob"),
    dispatch: (m) => msgs.push(m),
    log: () => {},
    mic: async () => true,
    streams: {} as Streams,
    threads: () => [],
    t3poName: "T-3PO",
    ear: () => null,
    transcriber: () => null,
  });
  run(drivers, { type: "t3.history", threadId: "l1", cursor: "c1" });
  run(drivers, { type: "t3.history", threadId: "b1", cursor: "bad" });
  await new Promise((r) => setTimeout(r, 10));
  expect(reached.sort()).toEqual(["bob b1 bad", "laptop l1 c1"]);
  expect(msgs).toContainEqual({ type: "t3.history", threadId: "l1", cursor: "c1", page });
  expect(msgs).toContainEqual({ type: "t3.history", threadId: "b1", cursor: "bad", page: null });
});
