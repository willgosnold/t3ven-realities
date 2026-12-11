#!/usr/bin/env bun
// A fake T3 Code server: the websocket ticket endpoint, the socket protocol, and the few HTTP
// reads the app makes, playing scripted threads. Same script, same events in the same order.
// Every thread is made up here; nothing comes from a real server.
//
//   bun scripts/fake-t3.ts [scenario] [--port 4999] [--speed 1] [--tailnet <login>] [--links <file>] [--machine <label>] [--digest <file>] [--serve <file>] [--skew <seconds>]
//
// It also serves pocket's POST /t3ven/v1/session (tailnet/session.ts) and the gateway's wake phrases at
// /t3po/v1/wake (gateway/wake.ts), as bob does beside T3.
// --tailnet stands in for Tailscale Serve: every request carries that login, as from the operator
// on the tailnet, so a fresh page gets a session with nothing typed. Without it the route says 401.
// --links names a JSON file of the machines this fake's T3 links to, `[{id, label, urls}]`, read at
// every ask: POST /t3ven/v1/machines lists them (tailnet/machines.ts), and .../pair mints the
// credential FAKE-LINK for one, as T3's peerLinks.pairClient does. A missing file links nothing.
// --machine makes this fake another machine: its label, and ids that no other fake's collide with.
// --skew sets this fake's clock that many seconds off the wall clock, as a machine's clock can be.
// --digest names a file holding the digest service's address, once it runs: /digest/* goes there, as
// on bob. POST /fake/move?thread=&to=&env= moves a thread to the fake at `to`, as T3's handoff does.
// Its scenario `laptop` holds one finished thread.
// --serve names a JSON file of other Tailscale Serve mounts beside T3, `{"/even": "http://127.0.0.1:port"}`,
// read at every request: a path under a mount goes to the address behind it, whole, before the fake
// looks at it. A missing file mounts nothing. Its pairing takes FAKE-LINK as well as FAKE-PAIR.
//
// Scenarios: question, finished, failure, streaming, approval, working, suggestion, late, facts, phrases, next, history, demo, laptop, all (default).
// `history` holds a long thread whose bounded window keeps its last three turns: GET .../history
// serves the rest six messages at a time, after 1.5 s at speed 1, and its second page fails once.
// The token is not checked; pairing takes the code FAKE-PAIR. Commands from the client drive the
// threads: answer the question, steer or queue a message, stop, approve, settle, snooze, archive,
// visit, mark unread, launch. Each logs one `[fake-t3]` line, which scripts/verify.ts reads.
// T-3PO, asked to start something, launches a long thread in web, which its Undo can take back.
// T3's speech (/ws/voice and the cleanup request) is scripted too: it hears no words, only that
// the mic is loud, and writes VOICE_SAID a word for every 250 ms of loud audio.
import { withoutHudSuffix } from "../src/t3/old-hud.ts";
import { T3PO_INSTRUCTIONS } from "../src/t3po/prompt.ts";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sessionRoute } from "../tailnet/session.ts";
import { wakeStore } from "../gateway/wake.ts";
import { refusalLog } from "../tailnet/refused.ts";
import { liveTrust, LOGIN_HEADER } from "../tailnet/trust.ts";
import { machinesRoute } from "../tailnet/machines.ts";
import type { LinkedMachine } from "../src/config/machines.ts";
import { existsSync, readFileSync } from "node:fs";

type Json = Record<string, unknown>;

/** What the fake's speech writes for any speech, and what its cleanup makes of it. */
export const VOICE_SAID = "run the tests again and commit if they pass";
export const VOICE_CLEANED = "Run the tests again and commit if they pass.";

interface VoiceTake {
  loudMs: number;
  started: boolean;
}

/** T3's /ws/voice, scripted: `ready`, an update per audio frame, `finished` on finish. */
function voiceMessage(ws: Ws, take: VoiceTake, msg: string | Buffer) {
  const said = () => VOICE_SAID.split(" ").slice(0, Math.floor(take.loudMs / 250)).join(" ");
  if (typeof msg !== "string") {
    const pcm = new Float32Array(new Uint8Array(msg).buffer);
    const rms = Math.sqrt(pcm.reduce((a, x) => a + x * x, 0) / Math.max(1, pcm.length));
    if (rms > 0.01) take.loudMs += (pcm.length / 16_000) * 1000;
    ws.send(JSON.stringify({ type: "update", revision: 0, text: said() ? { committed: said(), tentative: "" } : null }));
    return;
  }
  const m = JSON.parse(msg) as { type?: string; options?: { speechCustomWords?: unknown[] } };
  if (m.type === "start" && !take.started) {
    take.started = true;
    console.log(`[fake-t3] voice start with ${m.options?.speechCustomWords?.length ?? 0} custom words`);
    ws.send(JSON.stringify({ type: "ready" }));
  } else if (m.type === "finish" && take.started) {
    const text = take.loudMs > 0 ? VOICE_SAID : "";
    console.log(`[fake-t3] voice finished: "${text}"`);
    ws.send(JSON.stringify({ type: "finished", text }));
    ws.close(1000);
  } else {
    ws.send(JSON.stringify({ type: "error", message: "Live transcription failed. Please try recording again." }));
    ws.close(1008);
  }
}
type Ws = import("bun").ServerWebSocket<unknown>;

interface Sub {
  ws: Ws;
  requestId: string;
}

interface Thread {
  id: string;
  projectId: string;
  title: string;
  runs: Json[];
  messages: Json[];
  requests: Json[];
  items: Json[];
  lastVisitedAt: string | null;
  settledAt: string | null;
  snoozedUntil: string | null;
  snoozedAt: string | null;
  archivedAt: string | null;
  lastError: string | null;
  updatedAt: string;
  tags: string[];
  pinned: boolean;
  subs: Set<Sub>;
  /** The latest prompt suggestion, kept until another replaces it, as T3 Code keeps it in memory. */
  suggestion: Json | null;
  suggestionSubs: Set<Sub>;
  /** Bumped by a stop; a script that sees a new value ends. */
  generation: number;
  steer: string | null;
  replies: Map<string, (response: Json) => void>;
  /** PR links as the shell sends them. `Merge it` merges an open one. */
  pullRequests: Json[];
  createdAt: string;
  /** The thread whose agent launched this one: T3's `senderThreadId` on its first message. */
  launchedBy: string | null;
  /** The model its next turn runs on, as the shell sends it. */
  modelSelection: Json;
  /** T3's move of the thread to another machine, as the shell sends it (`handoff`). */
  handoff?: Json | null;
  /** Its bounded window holds only its last `window` items; the rest comes back a page at a time from /history. */
  window?: number;
  /** History cursors whose next read fails, as a flaky link would. */
  flaky?: Set<string>;
}

/** What a scripted turn does, one step at a time. */
interface Turn {
  tool(type: string, fields: Json, ms?: number): Promise<void>;
  say(text: string): Promise<void>;
  ask(questions: Json[]): Promise<Json>;
  approve(command: string): Promise<string>;
  fail(message: string): Promise<never>;
  wait(ms: number): Promise<void>;
  /** The next message the operator might send, offered `ms` after this run completes (1.5 s, as T3 Code does). */
  suggest(text: string, ms?: number): void;
}
type Script = (turn: Turn, text: string) => Promise<void>;

const PROJECTS = [
  { id: "proj-api", title: "api", workspaceRoot: "/fake/api" },
  { id: "proj-web", title: "web", workspaceRoot: "/fake/web" },
  { id: "proj-docs", title: "docs", workspaceRoot: "/fake/docs" },
  { id: "proj-infra", title: "infra", workspaceRoot: "/fake/infra" },
];
/** T3's "No project", which the fake makes on the first `projects.ensureScratch`, as T3 does. */
const SCRATCH = { id: "proj-scratch", title: "No project", workspaceRoot: "/fake/scratch" };

const levels = (id: string, def: string, ids: string[]) => ({
  id, label: "Reasoning", type: "select", options: ids.map((l) => ({ id: l, label: l[0]!.toUpperCase() + l.slice(1), ...(l === def ? { isDefault: true } : {}) })),
});
const CLAUDE_LEVELS = ["low", "medium", "high", "max"];
/** The server's providers as the config stream sends them: a legacy model and a disabled provider, which pickers hide. */
const PROVIDERS = [
  { instanceId: "claudeAgent", driver: "claudeAgent", displayName: "Claude", enabled: true, installed: true, status: "ready", models: [
    { slug: "claude-opus-5-5", name: "Claude Opus 5.5", isCustom: false, isDefault: true, capabilities: { optionDescriptors: [levels("effort", "medium", CLAUDE_LEVELS), { id: "fastMode", label: "Fast Mode", type: "boolean" }] } },
    { slug: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", isCustom: false, capabilities: { optionDescriptors: [levels("effort", "high", CLAUDE_LEVELS)] } },
    { slug: "claude-haiku-5-5", name: "Claude Haiku 5.5", isCustom: false, capabilities: { optionDescriptors: [levels("effort", "medium", CLAUDE_LEVELS)] } },
    { slug: "claude-opus-4-8", name: "Claude Opus 4.8", isCustom: false, isLegacy: true, capabilities: { optionDescriptors: [levels("effort", "high", CLAUDE_LEVELS)] } },
  ] },
  { instanceId: "codex", driver: "codex", displayName: "Codex", enabled: true, installed: true, status: "ready", models: [
    { slug: "gpt-6.1-terra", name: "GPT-6.1 Terra", isCustom: false, capabilities: { optionDescriptors: [levels("reasoningEffort", "low", ["low", "medium", "high"])] } },
  ] },
  { instanceId: "cursor", driver: "cursor", displayName: "Cursor", enabled: false, installed: false, status: "disabled", models: [] },
];

/** The `history` scenario's turns, oldest first: what was asked, and the turn's final reply. */
const HISTORY_TURNS: [string, string][] = [
  ["Find why the ledger export takes minutes.", "The export runs one query per row, so 40k rows means 40k queries.\n\nEach query is fast on its own, about 3 ms, but the round trips add up to two minutes on staging."],
  ["Batch the queries.", "Queries batched in pages of 500. The export now takes 9 s locally."],
  ["Run the export against staging.", "Staging export finished in 14 s. 41,212 rows, the same count as before."],
  [
    "Why 14 s and not 9?",
    Array.from({ length: 22 }, (_, i) => `${i + 1}. Staging sits a region away, so each of the 83 batches waits on the network before the next one starts.`).join("\n"),
  ],
  ["Add an index on ledger.account_id.", "Index added in migration 0051. The batched query now uses it, and staging takes 11 s."],
  ["Write a test for the batching.", "Two tests added: one for a partial last page, one for an empty ledger. Both pass."],
  ["Commit it.", "Committed as 4f2c1e0 on branch export-batching."],
  ["Open a PR.", "PR 31 opened: Batch the ledger export queries. Checks are running."],
  ["Summarize what changed for the changelog.", "HUD: Ledger export batched.\nStaging export 2 min to 11 s.\nPR 31 waits on review.\n\nThe export now reads the ledger in batches of 500 rows over an index on account_id."],
];

class Stopped extends Error {}
class Steered extends Error {}

export interface FakeT3 {
  origin: string;
  port: number;
  /** Resolves once every boot script reached its resting point. */
  ready: Promise<void>;
  stop(): void;
}

export function startFakeT3(scenario = "all", opts: { port?: number; speed?: number; epoch?: number; tailnet?: string; links?: string; machine?: string; digest?: string; serve?: string; skew?: number } = {}): FakeT3 {
  /** Ids this fake makes are its machine's, so two fakes in one deck never share one. */
  const own = (id: string) => (opts.machine ? `${opts.machine}-${id}` : id);
  const speed = opts.speed ?? 1;
  const threads = new Map<string, Thread>();
  const projects = (opts.machine ? [{ id: "proj-rig", title: "rig", workspaceRoot: "/fake/rig" }, PROJECTS[0]!] : PROJECTS).map((p) => ({ ...p, id: own(p.id) }));
  /** This fake's machine, as T3's environment descriptor names it. A machine's links name it by this id. */
  const environmentId = opts.machine ? `env-${opts.machine}` : "env-home";
  const label = opts.machine ?? "fake T3";
  const shellSubs = new Set<Sub>();
  let seq = 1000;
  // A clock that moves one second per event, so timestamps do not depend on wall time. The CLI
  // starts it at the wall time, so an app's own clock agrees with it about elapsed time.
  let tick = (opts.epoch ?? Date.parse("2026-12-07T10:00:00.000Z")) + (opts.skew ?? 0) * 1000;
  const now = () => new Date((tick += 1000)).toISOString();
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms * speed));

  const send = (sub: Sub, values: unknown[]) => {
    if (sub.ws.readyState === 1) sub.ws.send(JSON.stringify({ _tag: "Chunk", requestId: sub.requestId, values }));
  };

  // ---- Records and their wire forms ----

  const activeRun = (t: Thread) => t.runs.filter((r) => ["starting", "running", "waiting"].includes(r.status as string)).at(-1);
  const latestRun = (t: Thread) => t.runs.filter((r) => r.status !== "queued").at(-1);

  function shellRow(t: Thread): Json {
    const run = latestRun(t);
    const pending = t.requests.find((r) => r.status === "pending");
    return {
      id: t.id,
      projectId: t.projectId,
      title: t.title,
      status: activeRun(t)?.status ?? run?.status ?? "idle",
      latestRunId: run?.id ?? null,
      latestRunRequestedAt: run?.requestedAt ?? null,
      latestRunStartedAt: run?.startedAt ?? null,
      latestRunCompletedAt: run?.completedAt ?? null,
      createdAt: t.createdAt,
      activeRunId: activeRun(t)?.id ?? null,
      pendingRuntimeRequest: pending ? { id: pending.id, kind: pending.kind, createdAt: pending.createdAt, blocking: true } : null,
      lastError: t.lastError,
      lastVisitedAt: t.lastVisitedAt,
      updatedAt: t.updatedAt,
      settledAt: t.settledAt,
      settledOverride: t.settledAt ? "settled" : null,
      snoozedUntil: t.snoozedUntil,
      snoozedAt: t.snoozedAt,
      archivedAt: t.archivedAt,
      tags: t.tags,
      modelSelection: t.modelSelection,
      pullRequests: t.pullRequests,
      branchPullRequest: null,
      lineage: { parentThreadId: null },
      latestVisibleMessage: null,
      ...(t.handoff ? { handoff: t.handoff } : {}),
    };
  }

  const rows = (t: Thread, items: Json[]) => items.map((item, position) => ({ position, visibility: "local", sourceThreadId: t.id, sourceItemId: item.id, item }));
  const projection = (t: Thread, from: number): Json => ({
    thread: { id: t.id, projectId: t.projectId, title: t.title },
    runs: t.runs,
    messages: t.messages,
    runtimeRequests: t.requests,
    turnItems: [],
    visibleTurnItems: rows(t, t.items.slice(from)),
  });

  /** T3's history cursor is opaque to clients; the fake's names the first item a page ends before. */
  const cursorAt = (t: Thread, index: number) => `fake-cursor.${t.id}.${index}`;
  const indexOf = (t: Thread, cursor: string) => (cursor.startsWith(`fake-cursor.${t.id}.`) ? Number(cursor.split(".").at(-1)) : NaN);
  /** Where the bounded window starts: its last `window` items, or all of them. */
  const windowStart = (t: Thread) => (t.window === undefined ? 0 : Math.max(0, t.items.length - t.window));
  const threadSnapshot = (t: Thread) => {
    const from = windowStart(t);
    return { snapshotSequence: seq, projection: projection(t, from), historyCursor: from > 0 ? cursorAt(t, from) : null, hasMoreHistory: from > 0, latestLocalTurnOrdinal: null };
  };

  const MESSAGE_ITEMS = new Set(["user_message", "assistant_message"]);
  const HISTORY_PAGE = 6;
  /** One page of the conversation view before `cursor`: its last few messages, after a pause, as a long read takes. */
  async function historyPage(t: Thread, cursor: string): Promise<Response> {
    const end = indexOf(t, cursor);
    if (!(end >= 0 && end <= t.items.length)) return json({ _tag: "InvalidHistoryCursor" }, 400);
    await sleep(1500);
    if (t.flaky?.delete(cursor)) {
      console.log(`[fake-t3] history read of ${t.title} failed`);
      return json({ _tag: "OrchestrationThreadHistoryFailed" }, 500);
    }
    const before = t.items.slice(0, end).map((item, i) => ({ item, i })).filter((x) => MESSAGE_ITEMS.has(x.item.type as string));
    const page = before.slice(-HISTORY_PAGE);
    const start = page[0]?.i ?? 0;
    const more = before.length > page.length;
    console.log(`[fake-t3] history page of ${t.title}: ${page.length} message${page.length === 1 ? "" : "s"}${more ? "" : ", the first"}`);
    return json({ snapshotSequence: seq, items: rows(t, page.map((x) => x.item)), nextCursor: more ? cursorAt(t, start) : null, hasMoreHistory: more });
  }

  function shellChanged(t: Thread) {
    t.updatedAt = now();
    const location = t.archivedAt ? "archive" : "active";
    const values: Json[] = [{ kind: "thread.updated", sequence: ++seq, location, thread: shellRow(t) }];
    if (t.archivedAt) values.unshift({ kind: "thread.removed", sequence: ++seq, location: "active", threadId: t.id });
    for (const sub of shellSubs) send(sub, values);
  }

  function emit(t: Thread, type: string, payload: Json) {
    const value = { kind: "event", sequence: ++seq, event: { type, payload } };
    for (const sub of t.subs) send(sub, [value]);
    shellChanged(t);
  }

  const upsert = (list: Json[], record: Json) => {
    const i = list.findIndex((x) => x.id === record.id);
    if (i < 0) list.push(record);
    else list[i] = record;
  };
  const putRun = (t: Thread, run: Json) => (upsert(t.runs, run), emit(t, "run.updated", run));
  const putItem = (t: Thread, item: Json) => (upsert(t.items, item), emit(t, "turn-item.updated", item));
  const putMessage = (t: Thread, m: Json) => (upsert(t.messages, m), emit(t, "message.updated", m));
  const putRequest = (t: Thread, r: Json) => (upsert(t.requests, r), emit(t, "runtime-request.updated", r));

  let ordinal = 0;
  const item = (t: Thread, runId: string, type: string, fields: Json): Json => {
    const id = `item-${t.id}-${++ordinal}`;
    return { id, threadId: t.id, runId, ordinal, type, status: "running", title: null, nativeItemRef: { nativeId: `native-${ordinal}` }, startedAt: now(), completedAt: null, ...fields };
  };

  // ---- Turns ----

  function userMessage(t: Thread, runId: string, messageId: string, text: string, inputIntent: string) {
    putMessage(t, { id: messageId, threadId: t.id, runId, role: "user", text, streaming: false, createdBy: "user", createdAt: now(), updatedAt: now() });
    putItem(t, { ...item(t, runId, "user_message", { messageId, text, inputIntent, createdBy: "user" }), status: "completed" });
  }

  const suggestions = new Map<string, { text: string; ms: number }>();

  /** As T3 Code does, a few seconds after the run completed and only while nothing runs. */
  async function offerSuggestion(t: Thread, runId: string) {
    const offer = suggestions.get(runId);
    if (offer === undefined) return;
    const { text, ms } = offer;
    suggestions.delete(runId);
    await sleep(ms);
    if (activeRun(t)) return;
    t.suggestion = { runId, text };
    for (const sub of t.suggestionSubs) send(sub, [t.suggestion]);
  }

  function turnFor(t: Thread, run: Json, generation: number): Turn {
    const runId = run.id as string;
    const check = () => {
      if (t.generation !== generation) throw new Stopped();
      if (t.steer !== null) throw new Steered();
    };
    const say = async (text: string) => {
      check();
      const id = `msg-${t.id}-${++ordinal}`;
      const createdAt = now();
      const chunks = text.match(/[\s\S]{1,60}/g) ?? [""];
      putMessage(t, { id, threadId: t.id, runId, role: "assistant", text: chunks[0], streaming: chunks.length > 1, createdAt, updatedAt: createdAt });
      // T3 keeps the reply as a turn item too, which the conversation and its history read show.
      const said = item(t, runId, "assistant_message", { messageId: id, text: chunks[0], streaming: chunks.length > 1 });
      putItem(t, said);
      let offset = chunks[0]!.length;
      for (const [i, chunk] of chunks.slice(1).entries()) {
        await sleep(120);
        if (t.generation !== generation) throw new Stopped();
        const done = i === chunks.length - 2;
        const value = { kind: "text-delta", sequence: ++seq, target: "message", id, offset, chunk, occurredAt: now(), ...(done ? { done: true } : {}) };
        for (const sub of t.subs) send(sub, [value]);
        offset += chunk.length;
      }
      upsert(t.messages, { id, threadId: t.id, runId, role: "assistant", text, streaming: false, createdAt, updatedAt: now() });
      putItem(t, { ...said, text, streaming: false, status: "completed", completedAt: now() });
    };
    const waitFor = (requestId: string) => new Promise<Json>((resolve) => t.replies.set(requestId, resolve));
    return {
      async tool(type, fields, ms = 900) {
        check();
        const it = item(t, runId, type, fields);
        putItem(t, it);
        await sleep(ms);
        check();
        putItem(t, { ...it, status: "completed", completedAt: now() });
      },
      say,
      async ask(questions) {
        check();
        const requestId = `req-${t.id}-${++ordinal}`;
        const request = { id: requestId, kind: "user_input", status: "pending", nativeRequestRef: null, createdAt: now(), resolvedAt: null };
        putRequest(t, request);
        const it = { ...item(t, runId, "user_input_request", { requestId, questions }), status: "waiting" };
        putItem(t, it);
        const response = await waitFor(requestId);
        putRequest(t, { ...request, status: "resolved", resolvedAt: now(), answers: response.answers });
        putItem(t, { ...it, status: "completed", completedAt: now() });
        return (response.answers ?? {}) as Json;
      },
      async approve(command) {
        check();
        const cmd = item(t, runId, "command_execution", { input: command });
        putItem(t, cmd);
        const requestId = `req-${t.id}-${++ordinal}`;
        const nativeId = (cmd.nativeItemRef as Json).nativeId;
        const request = { id: requestId, kind: "command", status: "pending", nativeRequestRef: { nativeId }, createdAt: now(), resolvedAt: null };
        putRequest(t, request);
        const approval = { ...item(t, runId, "approval_request", { requestId, requestKind: "command", prompt: command }), status: "waiting" };
        putItem(t, approval);
        const response = await waitFor(requestId);
        const decision = String(response.decision ?? "decline");
        putRequest(t, { ...request, status: "resolved", resolvedAt: now(), decision });
        putItem(t, { ...approval, status: "completed", completedAt: now() });
        const allowed = decision.startsWith("accept");
        if (allowed) await sleep(600);
        putItem(t, { ...cmd, status: allowed ? "completed" : "failed", exitCode: allowed ? 0 : undefined, completedAt: now() });
        return decision;
      },
      async fail(message) {
        check();
        putItem(t, { ...item(t, runId, "error", { failure: { message } }), status: "failed" });
        t.lastError = message;
        throw Object.assign(new Error(message), { failedRun: true });
      },
      wait: (ms) => sleep(ms).then(check),
      suggest: (text, ms = 1500) => void suggestions.set(runId, { text, ms }),
    };
  }

  /** Runs a turn to its end: completed, failed, stopped, or steered into a short new ending. */
  async function runTurn(t: Thread, run: Json, script: Script, text: string) {
    const generation = t.generation;
    putRun(t, { ...run, status: "running", startedAt: now() });
    const end = (status: string) => {
      const current = t.runs.find((r) => r.id === run.id)!;
      putRun(t, { ...current, status, completedAt: now() });
    };
    try {
      await script(turnFor(t, run, generation), text);
      end("completed");
      void offerSuggestion(t, run.id as string);
    } catch (e) {
      if (e instanceof Stopped) return;
      if (e instanceof Steered) {
        const steer = t.steer!;
        t.steer = null;
        await turnFor(t, run, generation).say(`HUD: changed course.\nDoing this instead: ${steer}`).catch(() => {});
        if (t.generation === generation) end("completed");
      } else if ((e as { failedRun?: boolean }).failedRun) end("failed");
      else throw e;
    }
    if (t.generation !== generation) return;
    const next = t.runs.find((r) => r.status === "queued");
    if (next) {
      const m = t.messages.find((x) => x.id === next.userMessageId)!;
      userMessage(t, next.id as string, m.id as string, m.text as string, "queued_turn");
      await runTurn(t, next, scriptFor(t), m.text as string);
    }
  }

  function startRun(t: Thread, text: string, script: Script, messageId = `msg-${t.id}-${++ordinal}`): Promise<void> {
    const run = { id: `run-${t.id}-${t.runs.length + 1}`, threadId: t.id, ordinal: t.runs.length + 1, status: "starting", userMessageId: messageId, requestedAt: now(), startedAt: null, completedAt: null };
    putRun(t, run);
    userMessage(t, run.id, messageId, text, "turn_start");
    return runTurn(t, run, script, text).catch((e) => console.error(`[fake-t3] ${t.title}: ${String(e)}`));
  }

  function newThread(id: string, projectId: string, title: string): Thread {
    id = own(id);
    projectId = own(projectId);
    const t: Thread = {
      id, projectId, title, runs: [], messages: [], requests: [], items: [], lastVisitedAt: null, settledAt: null,
      snoozedUntil: null, snoozedAt: null, archivedAt: null, lastError: null, updatedAt: now(), tags: [], pinned: false, subs: new Set(), suggestion: null, suggestionSubs: new Set(), generation: 0, steer: null, replies: new Map(), pullRequests: [],
      createdAt: now(), launchedBy: null, modelSelection: { instanceId: "claudeAgent", model: "claude-haiku-5-5" },
    };
    threads.set(id, t);
    return t;
  }

  /** A thread whose one run already ended `ended`, written straight into its records. */
  function past(id: string, projectId: string, title: string, task: string, ended: "completed" | "failed") {
    const t = newThread(id, projectId, title);
    const runId = `run-${id}-1`;
    const messageId = `msg-${id}-${++ordinal}`;
    t.runs.push({ id: runId, threadId: id, ordinal: 1, status: ended, userMessageId: messageId, requestedAt: now(), startedAt: now(), completedAt: now() });
    t.messages.push({ id: messageId, threadId: id, runId, role: "user", text: task, streaming: false, createdAt: now(), updatedAt: now() });
    t.messages.push({ id: `msg-${id}-${++ordinal}`, threadId: id, runId, role: "assistant", text: `HUD: ${ended}.`, streaming: false, createdAt: now(), updatedAt: now() });
    if (ended === "failed") t.lastError = "the run failed";
  }

  // ---- Scripts ----

  const read = (path: string) => ["dynamic_tool", { toolName: "Read", title: `Read ${path}`, input: { file_path: path } }] as const;
  const run = (command: string) => ["command_execution", { input: `/bin/bash -lc '${command}'` }] as const;
  const edit = (path: string) => ["file_change", { fileName: path }] as const;

  /** A PR link with T3 Code's snapshot of it. */
  const prLink = (number: number, snapshot: Json): Json => ({
    host: "github.com", repository: "fake/api", number, url: `https://github.com/fake/api/pull/${number}`, source: "agent",
    linkedAt: now(), stack: null,
    snapshot: { state: "open", isDraft: false, title: "fake", headBranch: `fake-${number}`, baseBranch: "main", updatedAt: now(), syncedAt: now(), mergeability: "mergeable", ...snapshot },
  });

  /** What the agent does with `Merge it`: merges its open PR, as T3 Code's PR sync would then show. */
  const merge = (t: Thread): Script => async (turn) => {
    await turn.tool(...run("gh pr merge --squash"), 0);
    t.pullRequests = t.pullRequests.map((l) => ({ ...l, snapshot: { ...(l.snapshot as Json), state: "merged", mergedAt: now(), updatedAt: now() } }));
    await turn.say("PR merged. Branch deleted.");
  };

  const reply: Script = async (turn, text) => {
    await turn.tool(...read("/fake/README.md"));
    await turn.say(`Done. You asked: ${text.split("\n")[0]}`);
  };

  /**
   * T-3PO: asked to start work, it launches a long thread in web, as its t3_thread_launch does. Asked
   * to start it on a machine this fake links to, it launches there over the link, as T3 forwards
   * t3_thread_launch with that machine's environmentId, and names the machine. A machine that does
   * not answer is asleep, and nothing starts.
   */
  const concierge = (t3po: Thread): Script => async (turn, text) => {
    if (text === T3PO_INSTRUCTIONS || !/new thread|start/i.test(text)) return reply(turn, text);
    // The ear may hear "elitebook" as "elite book".
    const squashed = text.toLowerCase().replace(/[^a-z0-9]/g, "");
    const there = linked().find((m) => squashed.includes(m.label.toLowerCase().replace(/[^a-z0-9]/g, "")));
    if (there) {
      const sender = { environmentId, label };
      const res = await fetch(`${there.urls[0]}/fake/launch`, { method: "POST", body: JSON.stringify({ title: "fix the oauth redirect", sender, createdAt: now() }), signal: AbortSignal.timeout(3000) }).then(
        (r) => r.json() as Promise<{ project?: string; threadId?: string }>,
        () => null,
      );
      if (!res?.project) return turn.say(`${there.label} is asleep.\nNothing started.`);
      // T3's record of the call and its result in T-3PO's own transcript: what Undo proves a launch over a link by.
      await turn.tool("dynamic_tool", { toolName: "mcp__t3__t3_thread_launch", input: { environmentId: there.id, title: "fix the oauth redirect" }, output: { content: [{ type: "text", text: JSON.stringify({ threadId: res.threadId }) }] } }, 0);
      console.log(`[fake-t3] launch fix the oauth redirect on ${there.label} by T-3PO`);
      return turn.say(`Started: fix the oauth redirect\nin ${res.project} on ${there.label}`);
    }
    const child = newThread(`fake-launched-${threads.size + 1}`, "proj-web", "fix the oauth redirect");
    child.launchedBy = t3po.id;
    console.log(`[fake-t3] launch ${child.title} in proj-web by T-3PO`);
    shellChanged(child);
    void startRun(child, "Fix the OAuth redirect.", async (work) => {
      for (let i = 0; i < 240; i++) await work.tool(...read(`/fake/web/src/auth/${i % 6}.ts`), 15_000);
    });
    // With other machines linked, every thread T-3PO names says its machine (v7); with none, none does.
    await turn.say(`Started: fix the oauth redirect\nin web${linked().length ? ` on ${label}` : ""}`);
  };
  /** What a thread does with the operator's next message, when its scenario says more than `reply`. */
  const followUps = new Map<string, Script>();
  const scriptFor = (t: Thread): Script => followUps.get(t.id) ?? (/T-3PO$/.test(t.title) ? concierge(t) : reply);

  const BOOT: Record<string, () => Promise<void>> = {
    async question() {
      const t = newThread("fake-question", "proj-web", "which migration first");
      void startRun(t, "Plan the billing migrations.", async (turn) => {
        await turn.tool(...read("/fake/web/db/migrations/0042_billing.sql"));
        const answers = await turn.ask([{
          id: "squash", header: "Migrations", question: "Squash the two billing migrations into one, or keep them separate?",
          options: [{ label: "Squash", description: "One migration, simpler rollback." }, { label: "Keep separate", description: "Two steps, easier review." }],
          multiSelect: false,
        }]);
        await turn.tool(...edit("/fake/web/db/migrations/0042_billing.sql"));
        await turn.say(`HUD: migrations updated.\nYour answer: ${String(answers.squash)}.\nTests pass.`);
      });
      await settle();
    },
    async finished() {
      const seen = newThread("fake-seen", "proj-docs", "update readme");
      await startRun(seen, "Update the readme install steps.", async (turn) => {
        await turn.tool(...edit("/fake/docs/README.md"), 0);
        await turn.say("HUD: readme updated.\nInstall steps now use bun.");
      });
      seen.lastVisitedAt = now();
      shellChanged(seen);
      const t = newThread("fake-finished", "proj-api", "fix the oauth redirect loop in the callback handler and add a regression test");
      t.lastVisitedAt = now();
      await startRun(t, "Fix the oauth redirect loop.", async (turn) => {
        await turn.tool(...read("/fake/api/src/auth.ts"), 0);
        await turn.tool(...edit("/fake/api/src/auth.ts"), 0);
        await turn.tool(...run("pnpm test auth"), 0);
        await turn.say("HUD: redirect loop fixed.\nThe callback kept the old state param.\n12 auth tests pass.\nReady for review.\n\nThe loop came from the callback handler reusing the state parameter from the first attempt, so every retry looked like a replay.");
      });
    },
    async failure() {
      const t = newThread("fake-failure", "proj-infra", "bump node");
      await startRun(t, "Bump node to 24 in CI.", async (turn) => {
        await turn.tool(...edit("/fake/infra/.github/workflows/ci.yml"), 0);
        await turn.tool(...run("pnpm install"), 0);
        await turn.fail("pnpm install failed: engine node>=24 not satisfied");
      });
    },
    async streaming() {
      const t = newThread("fake-streaming", "proj-web", "refactor billing");
      const files = ["invoice", "tax", "currency", "discount", "ledger", "refund", "payout", "receipt"];
      void startRun(t, "Refactor the billing module.", async (turn) => {
        for (const f of files) {
          await turn.tool(...read(`/fake/web/src/billing/${f}.ts`), 1200);
          await turn.tool(...edit(`/fake/web/src/billing/${f}.ts`), 1200);
          await turn.tool(...run(`pnpm test billing/${f}`), 1500);
        }
        await turn.say("HUD: billing refactored.\nEight modules now share one money type.\nAll billing tests pass.\n\n" +
          "Each module used to carry its own rounding rules. They now go through one Money type with a single rounding mode, which removed three subtle off-by-one-cent bugs in refunds and payouts.");
      });
      await settle();
    },
    async approval() {
      const t = newThread("fake-approval", "proj-api", "migrate staging");
      void startRun(t, "Run the staging migration.", async (turn) => {
        const decision = await turn.approve("pnpm db:migrate --env staging");
        await turn.say(decision.startsWith("accept") ? "HUD: staging migrated." : "HUD: migration skipped.");
      });
      await settle();
    },
    async suggestion() {
      const t = newThread("fake-suggest", "proj-api", "add rate limit");
      t.lastVisitedAt = now();
      await startRun(t, "Add a rate limit to the public API.", async (turn) => {
        await turn.tool(...edit("/fake/api/src/limit.ts"), 0);
        await turn.tool(...run("pnpm test limit"), 0);
        await turn.say("HUD: rate limit added.\n100 requests a minute per token.\n4 new tests pass.\nNot committed yet.");
        turn.suggest("commit this");
      });
      const long = newThread("fake-suggest-long", "proj-web", "audit webhooks");
      long.lastVisitedAt = now();
      await startRun(long, "Audit the webhook handlers for missing limits.", async (turn) => {
        await turn.tool(...read("/fake/web/src/webhooks.ts"), 0);
        await turn.say("HUD: two handlers have no limit.\nstripe and github webhooks.\nPlan written, nothing changed.");
        turn.suggest("apply the same rate limit to the stripe and github webhook handlers and add a test for each");
      });
      await sleep(1600);
    },
    /**
     * The demo clip's story (scripts/demo-overlay.ts): one thread works for 50 s, long enough for
     * the simulator to boot, then finishes with short lines and T3's suggestion. Sent, it works again.
     */
    async demo() {
      const t = newThread("fake-demo", "proj-web", "add dark mode to settings");
      t.lastVisitedAt = now();
      followUps.set(t.id, async (turn) => {
        for (const step of [run("git commit -am 'Add dark mode'"), run("git push -u origin dark-mode"), run("gh pr create --fill")]) await turn.tool(...step, 4_000);
        await turn.say("PR #48 open.");
      });
      void startRun(t, "Add a dark mode to the settings page.", async (turn) => {
        const files = ["theme", "settings", "toggle", "settings.test"];
        for (let i = 0; i < 12; i++) await turn.tool(...edit(`/fake/web/src/${files[i % files.length]}.tsx`), 4_000);
        await turn.tool(...run("pnpm test settings"), 2_000);
        await turn.say("Dark mode is in. Settings follow the system theme. 12 tests pass, nothing is committed yet.\n\nThe theme lives in `src/theme.tsx`.");
        turn.suggest("commit and open a PR");
      });
      await settle();
    },
    /** A finished card whose suggestion arrives 45 s after its run, after the simulator boots, so a menu opened at once gets the row late. */
    async late() {
      const t = newThread("fake-late", "proj-api", "add rate limit");
      t.lastVisitedAt = now();
      await startRun(t, "Add a rate limit to the public API.", async (turn) => {
        await turn.tool(...edit("/fake/api/src/limit.ts"), 0);
        await turn.say("HUD: rate limit added.\n100 requests a minute per token.\n4 new tests pass.\nNot committed yet.");
        turn.suggest("commit this", 45_000);
      });
    },
    async facts() {
      const green = newThread("fake-green", "proj-api", "add retry to the webhook sender");
      green.pullRequests = [prLink(12, { checksState: "passing", additions: 120, deletions: 30, changedFiles: 4 })];
      green.lastVisitedAt = now();
      await startRun(green, "Add retries to the webhook sender and open a PR.", async (turn) => {
        await turn.tool(...edit("/fake/api/src/webhooks/send.ts"), 0);
        await turn.tool(...run("gh pr create --fill"), 0);
        await turn.say("HUD: retries added, PR #12 open.\nThree tries with backoff.\n6 new tests pass.");
      });
      const red = newThread("fake-red", "proj-web", "drop the legacy invoice page");
      red.pullRequests = [prLink(31, { checksState: "failing", additions: 8, deletions: 412, changedFiles: 9 })];
      red.lastVisitedAt = now();
      await startRun(red, "Remove the legacy invoice page and open a PR.", async (turn) => {
        await turn.tool(...edit("/fake/web/src/pages/invoice-legacy.tsx"), 0);
        await turn.tool(...run("gh pr create --fill"), 0);
        await turn.say("HUD: legacy invoice page removed.\nPR #31 open.\nLinks to it now go to /invoices.");
      });
    },
    /**
     * A finished card, a failed one and one that asks in prose, written as agents write now: no
     * block, the outcome in the first paragraph, detail after. T3 Code suggests a reply only for
     * the finished one, as it does live. The digest service's stub turns each into short lines.
     */
    async next() {
      const done = newThread("fake-next-done", "proj-api", "add rate limit to the public api");
      done.lastVisitedAt = now();
      await startRun(done, "Add a rate limit to the public API.", async (turn) => {
        await turn.tool(...edit("/fake/api/src/limit.ts"), 0);
        await turn.tool(...run("pnpm test limit"), 0);
        await turn.say("Rate limit added to the public API. Each token gets 100 requests a minute. Four new tests pass, nothing is committed yet.\n\nThe bucket lives in `src/limit.ts` and sits in front of every public route. Past the limit the API answers 429 with a Retry-After header, and the bucket refills one request every 600 ms. The tests cover the limit, the refill, the header and a burst of 150 requests.");
        turn.suggest("commit this");
      });
      const asked = newThread("fake-next-asked", "proj-web", "tidy the billing migrations");
      asked.lastVisitedAt = now();
      await startRun(asked, "Tidy the billing migrations.", async (turn) => {
        await turn.tool(...read("/fake/web/db/migrations/0042_billing.sql"), 0);
        await turn.say("Both billing migrations are unapplied. I changed nothing yet. Squash them into one, or keep them separate?\n\nOne file is simpler to roll back. Two are easier to review, since 0042 only adds tables and 0043 backfills them from the old invoices.");
      });
      const failed = newThread("fake-next-failed", "proj-infra", "bump node to 24 in ci");
      failed.lastVisitedAt = now();
      await startRun(failed, "Bump node to 24 in CI.", async (turn) => {
        await turn.tool(...edit("/fake/infra/.github/workflows/ci.yml"), 0);
        await turn.tool(...run("pnpm install"), 0);
        await turn.say("Install failed on node 24. Two packages pin node 22: sharp and canvas. Bumping them needs a new libvips in the image.\n\nThe workflow change is in `.github/workflows/ci.yml`, uncommitted. Everything else in the install resolved.");
        await turn.fail("pnpm install failed: engine node>=24 not satisfied");
      });
    },
    /** One thread that works a while, then stops with a long reply: its card shows first lines, then the digest. */
    async digest() {
      const t = newThread("fake-digest", "proj-api", "add rate limit to the public api");
      void startRun(t, "Add a rate limit to the public API.", async (turn) => {
        for (const f of ["limit", "routes", "limit.test", "routes.test"]) await turn.tool(...edit(`/fake/api/src/${f}.ts`), 2000);
        await turn.tool(...run("pnpm test limit"), 2000);
        await turn.say("Rate limit added to the public API. Each token gets 100 requests a minute. Four new tests pass, nothing is committed yet.\n\nThe bucket lives in `src/limit.ts` and sits in front of every public route. Past the limit the API answers 429 with a Retry-After header, and the bucket refills one request every 600 ms. The tests cover the limit, the refill, the header and a burst of 150 requests.");
        turn.suggest("commit this");
      });
      await settle();
    },
    /** Three failed threads and three finished ones, to teach Quick reply from the glasses and see it differ. */
    async phrases() {
      past("fake-fail-1", "proj-api", "bump node in ci", "Bump node in CI.", "failed");
      past("fake-fail-2", "proj-web", "fix flaky upload test", "Fix the flaky upload test.", "failed");
      past("fake-fail-3", "proj-infra", "rotate the deploy key", "Rotate the deploy key.", "failed");
      past("fake-done-1", "proj-docs", "rewrite the intro", "Rewrite the intro.", "completed");
      past("fake-done-2", "proj-api", "tidy request logging", "Tidy the request logging.", "completed");
      past("fake-done-3", "proj-web", "trim the bundle", "Trim the bundle.", "completed");
    },
    async laptop() {
      const t = newThread("fake-bench", "proj-rig", "bench the new kernel");
      t.pullRequests = [prLink(7, { checksState: "passing", additions: 40, deletions: 12, changedFiles: 2 })];
      t.lastVisitedAt = now();
      await startRun(t, "Bench the new kernel against the old one.", async (turn) => {
        await turn.tool(...run("make bench"), 0);
        await turn.say("The new kernel is 4% faster than the old one across the whole bench suite, and the scheduler test gained the most at 9%. No test regressed in the 212 that ran, and memory use stayed flat. The raw numbers are in bench/results.md if you want to compare the runs yourself.");
      });
    },
    /**
     * A long finished thread whose window holds its last three turns, the rest read a page at a
     * time, the second page failing once; and a working thread with two turns behind its ticker.
     * Every turn's time is hours back, so the reader's strip shows an age.
     */
    async history() {
      const was = tick;
      tick -= 7 * 60 * 60_000;
      const t = newThread("fake-history", "proj-api", "speed up the ledger export");
      t.lastVisitedAt = now();
      for (const [i, [ask, answer]] of HISTORY_TURNS.entries()) {
        const by = i === 2 ? "agent" : "user";
        await startRun(t, ask, async (turn) => {
          await turn.tool(...run(`pnpm test ledger ${i + 1}`), 0);
          if (i === 0) await turn.say("Reading the export code first.");
          await turn.say(answer);
        });
        if (by === "agent") for (const it of t.items) if (it.type === "user_message" && it.text === ask) it.createdBy = "agent";
        tick += 40 * 60_000;
      }
      const lastRuns = new Set(t.runs.slice(-3).map((r) => r.id));
      t.window = t.items.filter((it) => lastRuns.has(it.runId as string)).length;
      // The second page back fails once.
      const firstPage = t.items.slice(0, windowStart(t)).map((it, i) => ({ it, i })).filter((x) => MESSAGE_ITEMS.has(x.it.type as string)).slice(-HISTORY_PAGE);
      t.flaky = new Set([cursorAt(t, firstPage[0]!.i)]);
      shellChanged(t);
      const w = newThread("fake-history-work", "proj-web", "port the importer");
      for (const [ask, answer] of HISTORY_TURNS.slice(0, 2)) {
        await startRun(w, ask.replace("ledger export", "importer"), async (turn) => {
          await turn.tool(...read("/fake/web/src/import.ts"), 0);
          await turn.say(answer.replace("export", "import"));
        });
        tick += 40 * 60_000;
      }
      tick = Math.max(tick, was);
      void startRun(w, "Now port the CSV parser too.", async (turn) => {
        for (let i = 0; i < 240; i++) await turn.tool(...read(`/fake/web/src/import/${["csv", "rows", "parse", "map"][i % 4]}.ts`), 15_000);
      });
      await settle();
    },
    async working() {
      const t = newThread("fake-working", "proj-infra", "rotate staging certs");
      tick -= 20 * 60_000; // The run began twenty minutes before the fake booted.
      void startRun(t, "Rotate the staging TLS certificates.", async (turn) => {
        for (let i = 0; i < 240; i++) await turn.tool(...run(`kubectl rollout status deploy/edge-${i % 8}`), 15_000);
        await turn.say("HUD: staging certs rotated.");
      });
      tick += 20 * 60_000;
      await settle();
    },
  };

  /** Lets boot scripts run up to the point where they wait. */
  const settle = () => new Promise((r) => setTimeout(r, 50));

  // ---- Commands ----

  function command(c: Json): Json {
    const t = threads.get(String(c.threadId));
    if (!t) throw new Error(`unknown thread ${String(c.threadId)}`);
    // One line per command, for scripts/verify.ts to prove side effects.
    const detail = c.text ?? c.answers ?? c.decision ?? c.snoozedUntil ?? c.modelSelection;
    console.log(`[fake-t3] command ${String(c.type)} on ${t.title}${detail === undefined ? "" : `: ${JSON.stringify(detail)}`}`);
    switch (c.type) {
      case "message.dispatch": {
        // As T3 Code does: a message someone sent ends a settle and a snooze.
        t.settledAt = t.snoozedUntil = t.snoozedAt = null;
        firstMessage(t);
        const text = String(c.text);
        console.log(`[fake-t3] message to ${t.title}: ${JSON.stringify(text)}`);
        const messageId = String(c.messageId);
        const active = activeRun(t);
        const mode = (c.dispatchMode as Json | undefined)?.type;
        if (active && mode === "queue_after_active") {
          const queued = { id: `run-${t.id}-${t.runs.length + 1}`, threadId: t.id, ordinal: t.runs.length + 1, status: "queued", queuePosition: 1, userMessageId: messageId, requestedAt: now(), startedAt: null, completedAt: null };
          upsert(t.messages, { id: messageId, threadId: t.id, runId: queued.id, role: "user", text, streaming: false, createdAt: now(), updatedAt: now() });
          putRun(t, queued);
        } else if (active) {
          userMessage(t, active.id as string, messageId, text, "steer");
          t.steer = withoutHudSuffix(text);
        } else void startRun(t, text, withoutHudSuffix(text) === "Merge it" && t.pullRequests.length ? merge(t) : scriptFor(t), messageId);
        break;
      }
      case "runtime-request.respond": {
        const resume = t.replies.get(String(c.requestId));
        if (!resume) throw new Error("no such pending request");
        t.replies.delete(String(c.requestId));
        resume(c);
        break;
      }
      case "thread.stop": {
        const active = activeRun(t);
        t.generation++;
        t.replies.clear();
        for (const r of t.requests.filter((x) => x.status === "pending")) putRequest(t, { ...r, status: "cancelled", resolvedAt: now() });
        for (const it of t.items.filter((x) => x.status === "running" || x.status === "waiting")) putItem(t, { ...it, status: "interrupted" });
        if (active) putRun(t, { ...active, status: "interrupted", completedAt: now() });
        for (const q of t.runs.filter((r) => r.status === "queued")) putRun(t, { ...q, queueHeld: true });
        break;
      }
      case "thread.settle":
        t.settledAt = now();
        t.snoozedUntil = t.snoozedAt = null;
        shellChanged(t);
        break;
      case "thread.snooze":
        t.snoozedUntil = String(c.snoozedUntil);
        t.snoozedAt = now();
        shellChanged(t);
        break;
      case "thread.archive":
        t.archivedAt = now();
        shellChanged(t);
        break;
      case "thread.pin":
        t.pinned = true;
        break;
      case "thread.model-selection.set":
      case "provider.switch":
        t.modelSelection = c.modelSelection as Json;
        shellChanged(t);
        break;
      case "thread.tag.set":
        t.tags = c.tagged ? [...new Set([...t.tags, String(c.tag)])] : t.tags.filter((x) => x !== c.tag);
        shellChanged(t);
        break;
      case "thread.visit":
        t.lastVisitedAt = String(c.visitedAt);
        shellChanged(t);
        break;
      case "thread.mark-unread": {
        const done = latestRun(t)?.completedAt;
        t.lastVisitedAt = done ? new Date(Date.parse(String(done)) - 1).toISOString() : null;
        shellChanged(t);
        break;
      }
      default:
        break;
    }
    return { sequence: seq };
  }

  /**
   * As T3 does (Orchestrator: the first fresh dispatch establishes a read watermark), a thread
   * never visited counts as read from its first message on, so the run it starts ends unseen.
   */
  const firstMessage = (t: Thread) => {
    if (t.lastVisitedAt === null) t.lastVisitedAt = new Date(tick).toISOString();
  };

  function launch(p: Json): Json {
    const t = newThread(`fake-launched-${threads.size + 1}`, String(p.projectId), String(p.title));
    firstMessage(t);
    if (p.modelSelection) t.modelSelection = p.modelSelection as Json;
    console.log(`[fake-t3] launch ${t.title} in ${String(p.projectId)} on ${JSON.stringify(t.modelSelection)}`);
    shellChanged(t);
    void startRun(t, String((p.initialMessage as Json | undefined)?.text ?? ""), scriptFor(t));
    return { threadId: t.id, resumed: false, sequence: seq };
  }

  /** A thread an agent on another machine launched here over its link: T3 records only the link it came over. */
  function launchedHere(body: Json): Json {
    const sender = body.sender as Json;
    const project = projects[0]!;
    const t = newThread(`fake-linked-${threads.size + 1}`, "x", String(body.title));
    t.projectId = project.id;
    // Each fake keeps its own clock; real machines agree on the wall clock, so the launch is stamped with the sender's time.
    t.createdAt = String(body.createdAt);
    firstMessage(t);
    console.log(`[fake-t3] launch ${t.title} in ${project.id} over the link from ${String(sender.label)}`);
    shellChanged(t);
    // It stops on a question, so it is a card of its own while it still counts as working for Undo.
    void startRun(t, "Fix the OAuth redirect.", async (work) => {
      await work.tool(...read("/fake/rig/src/auth/redirect.ts"), 0);
      await work.ask([{
        id: "url", header: "Redirect", question: "Keep the redirect on /callback, or move it to /auth/done?",
        options: [{ label: "Keep /callback", description: "No config change." }, { label: "Move it", description: "Update the provider too." }],
        multiSelect: false,
      }]);
      await work.say("HUD: redirect fixed.");
    });
    return { threadId: t.id, project: project.title };
  }

  // ---- A move to another machine, as T3's ThreadHandoff does it ----

  /**
   * Moves this thread to the fake at `to.url`, which T3 knows as environment `to.env`: the copy here
   * is `departing`, the other machine imports it under a new id (`thread:import:...`) with its
   * conversation and starts its continuation, and the copy here is `departed`.
   */
  async function moveTo(t: Thread, to: { url: string; env: string; label: string }, projectId?: string): Promise<Json> {
    const handoffId = `handoff-${++ordinal}`;
    t.handoff = { state: "departing", handoffId, environmentId: to.env, label: to.label };
    shellChanged(t);
    console.log(`[fake-t3] move ${t.title}: departing`);
    // As T3's t3_thread_import: each message keeps the time this machine's clock gave it.
    const messages = t.messages.map((m) => ({ role: m.role, text: m.text, createdAt: m.createdAt }));
    const landed = (await (await fetch(`${to.url}/fake/import`, { method: "POST", body: JSON.stringify({ sourceThreadId: t.id, handoffId, title: t.title, projectId, messages, from: label }) })).json()) as { threadId: string };
    await sleep(400);
    t.handoff = { state: "departed", handoffId, environmentId: to.env, label: to.label, threadId: landed.threadId };
    shellChanged(t);
    console.log(`[fake-t3] move ${t.title}: departed as ${landed.threadId}`);
    return t.handoff;
  }

  /** `POST /fake/move?thread=&to=&env=`: a journey moves a thread as T3 Code's Move would. */
  async function move(q: URLSearchParams): Promise<Response> {
    const t = threads.get(q.get("thread") ?? "");
    const to = q.get("to");
    if (!t || !to) return json({ error: "send thread and to" }, 400);
    return json(await moveTo(t, { url: to, env: q.get("env") ?? "env-other", label: "the other machine" }));
  }

  /**
   * The other side of a move: the thread lands idle under its import id, with the conversation as
   * run-less history stamped with the other machine's times (as T3's importedHistory does), then
   * its continuation runs.
   */
  function importThread(body: Json): Json {
    const id = `thread:import:${String(body.sourceThreadId)}-${String(body.handoffId)}`;
    const t = newThread("x", projects[0]!.id.replace(opts.machine ? `${opts.machine}-` : "", ""), String(body.title));
    threads.delete(t.id);
    t.id = id;
    if (typeof body.projectId === "string") t.projectId = body.projectId;
    for (const [i, m] of ((body.messages as Json[] | undefined) ?? []).entries()) t.messages.push({ ...m, id: `${id}:${String(i).padStart(6, "0")}`, threadId: id, runId: null, streaming: false, updatedAt: m.createdAt });
    threads.set(id, t);
    shellChanged(t);
    console.log(`[fake-t3] import ${t.title} as ${id} from ${String(body.from ?? "another machine")} into ${t.projectId}`);
    setTimeout(() => {
      void startRun(t, "This thread was just moved here from another machine. Continue where it left off.", async (turn) => {
        await turn.tool(...run("make bench"), 12_000);
        await turn.say(`HUD: picked up on ${label}.\nThe uncommitted work came along.`);
      });
    }, 300);
    return { threadId: id };
  }

  /** Where a thread could move, as T3's threadHandoff.options answers: each link, with the project there of the thread's repository. */
  async function moveOptions(t: Thread): Promise<Json[]> {
    const title = projects.find((p) => p.id === t.projectId)?.title;
    return Promise.all(
      linked().map(async (m) => {
        const there = await fetch(`${m.urls[0]}/api/projects`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json() as Promise<{ projects: { id: string; title: string }[] }>, () => null);
        const base = { environmentId: m.id, label: m.label };
        if (!there) return { ...base, projectId: null, reason: "Not answering right now." };
        const match = there.projects.find((p) => p.title === title);
        return match ? { ...base, projectId: match.id, reason: null } : { ...base, projectId: null, reason: `No project there has this repository (fake/${title}). Add it there first.` };
      }),
    );
  }

  /** T3's threadHandoff.start: refused while a turn runs, else the thread moves over one of this machine's links. */
  async function moveStart(p: Json): Promise<Json> {
    const t = threads.get(String(p.threadId));
    if (!t) throw new Error("The thread was not found.");
    if (activeRun(t)) throw new Error("The thread is running a turn. Stop it, then move it.");
    const m = linked().find((l) => l.id === p.environmentId);
    if (!m) throw new Error("That environment is not linked.");
    return moveTo(t, { url: m.urls[0]!, env: m.id, label: m.label }, typeof p.projectId === "string" ? p.projectId : undefined);
  }

  // ---- Transport ----

  const exit = (ws: Ws, requestId: string, result: { value: unknown } | { error: string }) =>
    ws.send(JSON.stringify({
      _tag: "Exit",
      requestId,
      exit: "value" in result ? { _tag: "Success", value: result.value } : { _tag: "Failure", cause: [{ _tag: "Fail", error: { message: result.error } }] },
    }));

  const streams = new Map<string, { sub: Sub; set: Set<Sub> }>();

  function onRequest(ws: Ws, f: Json) {
    const requestId = String(f.id);
    const payload = (f.payload ?? {}) as Json;
    const sub = { ws, requestId };
    switch (f.tag) {
      case "orchestration.subscribeShell": {
        shellSubs.add(sub);
        streams.set(requestId, { sub, set: shellSubs });
        const active = [...threads.values()].filter((t) => !t.archivedAt).map(shellRow);
        send(sub, [{ kind: "snapshot", snapshot: { snapshotSequence: seq, threads: active, archivedThreads: [], projects } }, { kind: "synchronized" }]);
        return;
      }
      case "orchestration.subscribeThread": {
        const t = threads.get(String(payload.threadId));
        if (!t) return exit(ws, requestId, { error: "unknown thread" });
        t.subs.add(sub);
        streams.set(requestId, { sub, set: t.subs });
        send(sub, [{ kind: "snapshot", ...threadSnapshot(t) }, { kind: "synchronized" }]);
        return;
      }
      case "orchestration.subscribePromptSuggestion": {
        const t = threads.get(String(payload.threadId));
        if (!t) return exit(ws, requestId, { error: "unknown thread" });
        t.suggestionSubs.add(sub);
        streams.set(requestId, { sub, set: t.suggestionSubs });
        send(sub, [t.suggestion]);
        return;
      }
      case "orchestration.dispatchCommand":
        try {
          return exit(ws, requestId, { value: command(payload) });
        } catch (e) {
          return exit(ws, requestId, { error: String(e) });
        }
      case "orchestration.launchThread":
        return exit(ws, requestId, { value: launch(payload) });
      case "projects.ensureScratch": {
        if (!projects.some((p) => p.id === SCRATCH.id)) {
          projects.push(SCRATCH);
          for (const s of shellSubs) send(s, [{ kind: "project.updated", sequence: ++seq, project: SCRATCH }]);
        }
        return exit(ws, requestId, { value: { projectId: SCRATCH.id } });
      }
      case "subscribeServerConfig": {
        // What T3 Code's model picker reads: one snapshot, then nothing until something changes.
        streams.set(requestId, { sub, set: new Set([sub]) });
        send(sub, [{ version: 1, type: "snapshot", config: { providers: PROVIDERS } }]);
        return;
      }
      case "threadHandoff.options": {
        const t = threads.get(String(payload.threadId));
        if (!t) return exit(ws, requestId, { error: "The thread was not found." });
        void moveOptions(t).then((options) => exit(ws, requestId, { value: { options } }));
        return;
      }
      case "threadHandoff.start":
        console.log(`[fake-t3] threadHandoff.start ${String(payload.threadId)} to ${String(payload.environmentId)}`);
        void moveStart(payload).then(
          (value) => exit(ws, requestId, { value }),
          (e: Error) => exit(ws, requestId, { error: e.message }),
        );
        return;
      // What a service's own session asks bob's T3 about its links (tailnet/fleet.ts), as T3 answers.
      case "peerLinks.list":
        return exit(ws, requestId, { value: { links: linked().map((l) => ({ environmentId: l.id, label: l.label, urls: l.urls, status: "active", lastReachedAt: l.lastReachedAt })) } });
      case "peerLinks.pairClient": {
        const m = linked().find((l) => l.id === payload.environmentId);
        console.log(`[fake-t3] peerLinks.pairClient for ${String(payload.environmentId)}: ${m ? "a credential" : "unknown link"}`);
        return exit(ws, requestId, m ? { value: { type: "credential", environmentId: m.id, label: m.label, urls: m.urls, credential: "FAKE-LINK", expiresAt: new Date(Date.now() + 180_000).toISOString() } } : { error: "This environment is no longer linked to that one." });
      }
      case "orchestration.getArchivedShellSnapshot":
        return exit(ws, requestId, { value: { snapshotSequence: seq, projects, threads: [...threads.values()].filter((t) => t.archivedAt).map(shellRow) } });
      default:
        return exit(ws, requestId, { error: `the fake does not serve ${String(f.tag)}` });
    }
  }

  const CORS = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "authorization, content-type, x-t3-orchestration-protocol",
    "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
  };
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });

  let claims = 0;
  // A tailnet.json of the fake's own, never the operator's: an origin allowed on the phone page lands here.
  const tailnetFile = join(mkdtempSync(join(tmpdir(), "fake-tailnet-")), "tailnet.json");
  const trust = opts.tailnet ? liveTrust(opts.tailnet, [], tailnetFile) : null;
  const refused = refusalLog({ trust, file: tailnetFile, log: (line) => console.log(`[fake-t3] ${line}`) });
  const claim = sessionRoute({
    trust,
    refused,
    labelPrefix: "t3ven",
    device: () => "fake-phone",
    issue: async (label) => ({ token: `fake-tailnet-${++claims}`, sessionId: `fake-tailnet-${claims}`, expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString() }),
    log: (line) => console.log(`[fake-t3] ${line}`),
  });
  /** The machines this fake's T3 links to, from the --links file as it is now. */
  const linked = (): LinkedMachine[] => {
    if (!opts.links || !existsSync(opts.links)) return [];
    const list = JSON.parse(readFileSync(opts.links, "utf8")) as { id: string; label: string; urls: string[] }[];
    return list.map((m) => ({ ...m, lastReachedAt: null }));
  };
  const machines = machinesRoute({
    trust,
    log: (line) => console.log(`[fake-t3] ${line}`),
    hub: {
      list: async () => linked(),
      async pair(id) {
        const m = linked().find((l) => l.id === id);
        return m ? { type: "credential", urls: m.urls, credential: "FAKE-LINK" } : { type: "unsupported", reason: "refused" };
      },
    },
  });
  /** The gateway's wake phrases, as bob serves them beside T3 at /t3po. */
  const wake = wakeStore(undefined, (line) => console.log(`[fake-t3] wake ${line}`));
  const viaServe = (req: Request) => {
    if (!opts.tailnet) return req;
    const headers = new Headers(req.headers);
    headers.set(LOGIN_HEADER, opts.tailnet);
    return new Request(req, { headers });
  };

  /** The address behind the Serve mount this path is under, from the --serve file, or null. */
  const mounted = (path: string): string | null => {
    if (!opts.serve || !existsSync(opts.serve)) return null;
    const mounts = JSON.parse(readFileSync(opts.serve, "utf8")) as Record<string, string>;
    const at = Object.keys(mounts).find((m) => path === m || path.startsWith(`${m}/`));
    return at ? mounts[at]! : null;
  };

  const server = Bun.serve<{ voice?: VoiceTake }>({
    port: opts.port ?? 0,
    hostname: "127.0.0.1",
    fetch(req, srv) {
      const url = new URL(req.url);
      const behind = mounted(url.pathname);
      if (behind) {
        const to = `${behind}${url.pathname}${url.search}`;
        return fetch(to, { method: req.method, headers: viaServe(req).headers, ...(["PUT", "POST"].includes(req.method) ? { body: req.body } : {}) }).then(
          (res) => new Response(res.body, { status: res.status, headers: res.headers }),
          () => new Response("502 Bad Gateway", { status: 502 }),
        );
      }
      if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
      if (url.pathname === "/t3ven/v1/session") return claim(viaServe(req));
      if (url.pathname === "/t3ven/v1/refused") return refused.route(viaServe(req));
      if (url.pathname === "/t3po/v1/wake") return wake.route(req).then((res) => (Object.entries(CORS).forEach(([k, v]) => res.headers.set(k, v)), res));
      if (url.pathname === "/api/auth/websocket-ticket/rpc") return json({ ticket: "fake-ticket" });
      if (url.pathname === "/ws") return srv.upgrade(req, { data: {} }) ? undefined : new Response("upgrade failed", { status: 400 });
      if (url.pathname === "/api/auth/websocket-ticket/media") return json({ ticket: "fake-media-ticket" });
      if (url.pathname === "/ws/voice") {
        const voice: VoiceTake = { loudMs: 0, started: false };
        return srv.upgrade(req, { data: { voice } }) ? undefined : new Response("upgrade failed", { status: 400 });
      }
      if (url.pathname === "/api/voice/post-process" && req.method === "POST") {
        // T3's cleanup takes a moment, so the raw final shows before the cleaned one replaces it.
        return req.json().then(async (body: { transcript?: string }) => {
          console.log(`[fake-t3] voice cleanup: "${body.transcript}"`);
          await sleep(800);
          return json({ text: body.transcript === VOICE_SAID ? VOICE_CLEANED : body.transcript });
        });
      }
      // Any token is a live session that ends in 30 days, as a paired one does.
      // The token `refused` is no session, so a service that checks tokens can be seen turning one away.
      if (url.pathname === "/api/auth/session") {
        if (req.headers.get("authorization") === "Bearer refused") return json({ authenticated: false });
        return json({ authenticated: true, scopes: ["orchestration:read", "orchestration:operate"], sessionId: "fake-session", expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString() });
      }
      if (url.pathname === "/api/projects") return json({ projects });
      // What T3 does on this machine when another machine's agent launches a thread here over its link.
      if (url.pathname === "/fake/launch" && req.method === "POST") return req.json().then((body: Json) => json(launchedHere(body)));
      // Pairing, as T3 serves it. The one code it takes is FAKE-PAIR.
      if (url.pathname === "/.well-known/t3/environment") return json({ environmentId, label });
      if (url.pathname.startsWith("/t3ven/v1/machines")) return machines(viaServe(req), url.pathname.replace(/^\/t3ven/, ""));
      if (url.pathname === "/oauth/token" && req.method === "POST") {
        return req.text().then((body) => {
          const form = new URLSearchParams(body);
          const code = form.get("subject_token");
          const ok = code === "FAKE-PAIR" || code === "FAKE-LINK";
          console.log(`[fake-t3] pair ${ok ? "accepted" : "refused"} for ${form.get("client_label")} with scope "${form.get("scope")}"`);
          return ok ? json({ access_token: form.get("scope") === "orchestration:read" ? "fake-read" : "fake-paired", token_type: "Bearer", expires_in: 30 * 86_400 }) : json({ error: "invalid_grant" }, 400);
        });
      }
      // The digest service mounted at /digest, as Tailscale Serve mounts it beside T3 on bob.
      if (url.pathname.startsWith("/digest/") && opts.digest && existsSync(opts.digest)) {
        const to = `${readFileSync(opts.digest, "utf8").trim()}${url.pathname.slice("/digest".length)}${url.search}`;
        return fetch(to, { method: req.method, headers: req.headers, ...(req.method === "PUT" ? { body: req.body } : {}) }).then((res) => new Response(res.body, { status: res.status, headers: res.headers }));
      }
      if (url.pathname === "/fake/move" && req.method === "POST") return move(url.searchParams);
      if (url.pathname === "/fake/import" && req.method === "POST") return req.json().then((body: Json) => json(importThread(body)));
      const tr = /^\/api\/orchestration\/threads\/([^/]+)\/transcript$/.exec(url.pathname);
      if (tr) {
        const t = threads.get(decodeURIComponent(tr[1]!));
        if (!t) return json({ error: "unknown thread" }, 404);
        const stamp = (it: Json) =>
          it.type === "user_message" && t.launchedBy ? { ...it, senderThreadId: t.launchedBy } : it;
        return json({ items: t.items.map((it) => ({ item: stamp(it) })) });
      }
      const h = /^\/api\/orchestration\/threads\/([^/]+)\/history$/.exec(url.pathname);
      if (h) {
        const t = threads.get(decodeURIComponent(h[1]!));
        return t ? historyPage(t, url.searchParams.get("cursor") ?? "") : json({ error: "unknown thread" }, 404);
      }
      const m = /^\/api\/orchestration\/threads\/([^/]+)\/bounded$/.exec(url.pathname);
      if (m) {
        const t = threads.get(decodeURIComponent(m[1]!));
        return t ? json(threadSnapshot(t)) : json({ error: "unknown thread" }, 404);
      }
      return json({ error: "not served by the fake" }, 404);
    },
    websocket: {
      message(ws, msg) {
        const voice = ws.data.voice;
        if (voice) return voiceMessage(ws, voice, msg);
        const parsed: unknown = JSON.parse(String(msg));
        for (const f of (Array.isArray(parsed) ? parsed : [parsed]) as Json[]) {
          if (f._tag === "Request") onRequest(ws, f);
          else if (f._tag === "Ping") ws.send(JSON.stringify({ _tag: "Pong" }));
          else if (f._tag === "Interrupt") {
            const s = streams.get(String(f.requestId));
            if (s) s.set.delete(s.sub);
            streams.delete(String(f.requestId));
          }
        }
      },
      close(ws) {
        for (const [id, s] of streams) if (s.sub.ws === ws) (s.set.delete(s.sub), streams.delete(id));
      },
    },
  });

  // `late` and `demo` run only by name: their cards land well after boot, which would move the other scenarios' cards. `laptop` is another machine's.
  // `history` runs only by name: its two cards and their hours-old turns would move the others.
  const names = scenario === "all" ? Object.keys(BOOT).filter((n) => n !== "late" && n !== "demo" && n !== "laptop" && n !== "history") : [scenario];
  for (const n of names) if (!BOOT[n]) throw new Error(`unknown scenario "${n}"; one of ${Object.keys(BOOT).join(", ")}, all`);
  const ready = names.reduce((p, n) => p.then(() => BOOT[n]!()), Promise.resolve());

  return {
    origin: `http://127.0.0.1:${server.port}`,
    port: server.port!,
    ready,
    stop() {
      for (const t of threads.values()) t.generation++;
      server.stop(true);
    },
  };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const flag = (name: string) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const scenario = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--")) ?? "all";
  const fake = startFakeT3(scenario, { port: Number(flag("port") ?? 0), speed: Number(flag("speed") ?? 1), epoch: Date.now(), tailnet: flag("tailnet"), links: flag("links"), machine: flag("machine"), digest: flag("digest"), serve: flag("serve"), skew: Number(flag("skew") ?? 0) });
  await fake.ready;
  console.log(`fake T3 (${scenario}) on ${fake.origin}`);
}
