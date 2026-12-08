// The phone's gateway to T3: the deck as JSON and server-sent events, and the few things the
// phone can do to a thread. Holds the T3 protocol so the Android app holds none. See docs/ANDROID.md.
import { timingSafeEqual } from "node:crypto";
import { digestWatcher } from "../src/digest/client.ts";
import type { Digest } from "../src/digest/digest.ts";
import { applyShellItems, emptyShell, stoppedAt, type Shell } from "../src/hud/shell.ts";
import { connectT3, type T3Client } from "../src/t3/client.ts";
import { answerQuestion, settleThread, snoozeThread } from "../src/t3/commands.ts";
import { onlyTitled } from "../src/t3/filter.ts";
import type { ConnectionStatus, Suggestion, ThreadFeed, ThreadId } from "../src/t3/types.ts";
import { ensureT3po, findT3po } from "../src/t3po/t3po.ts";
import { undoLaunches } from "../src/t3po/undo.ts";
import { addressOf, parseWakePhrases } from "../src/voice/address.ts";
import { loadWake, saveWake } from "./wake.ts";
import { deckOf, resolveAnswer, waiting, type Deck, type Read } from "./deck.ts";
import { admit, type Trust } from "../tailnet/trust.ts";

export interface GatewayOptions {
  t3: { origin: string; token: string };
  /** The bearer secret the phone sends, unless it is the operator over the tailnet. */
  secret: string;
  /** The operator, who needs no secret through Tailscale Serve. Null or absent: the secret only. */
  trust?: Trust | null;
  host?: string;
  port?: number;
  /** A title prefix. With one set, only threads titled with it are seen or touched. */
  only: string;
  /** T-3PO's title and tag. A dev checkout's starts with its demo tag, so the fence lets it through. */
  t3poName: string;
  /**
   * The digest service, over loopback, and the token it checks: the gateway's own T3 token. Absent
   * or unreachable, every card keeps its reply's first lines.
   */
  digest?: { url: string; token: string };
  /** Where the wake phrases live. Absent: the defaults, kept in memory only. */
  wakeFile?: string;
  log?(entry: object): void;
}

export interface Gateway {
  url: string;
  /** The deck as the phone would get it now. */
  deck(): Deck;
  stop(): void;
}

/** What an action did. `steered`, `started` and `queued` are T3's own words for a sent message. */
export type Result = "steered" | "started" | "queued" | "sent" | "answered" | "snoozed" | "settled";

const KEEPALIVE_MS = 15_000;
const CLOCK_MS = 30_000;
const READ_MS = 5_000;
const TEXT_MAX = 8_000;
const SNOOZE_DEFAULT_H = 1;
const T3PO_SHOW_MS = 5_000;
/** A browser page, the phone page or pocket, may call: the tailnet header or the secret still decides. */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, PUT", "access-control-allow-headers": "authorization, content-type" };

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const timeout = <T>(p: Promise<T>, ms: number): Promise<T> =>
  Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms))]);

function sameSecret(given: string, secret: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The words in a request, trimmed unless `asSaid`: the door hands unaddressed text back exactly as it came. */
async function textOf(req: Request, { asSaid = false } = {}): Promise<string> {
  const body = (await req.json().catch(() => null)) as { text?: unknown } | null;
  const raw = typeof body?.text === "string" ? body.text : "";
  if (!raw.trim()) throw new HttpError(400, "say what? send {\"text\": \"...\"}");
  if (raw.length > TEXT_MAX) throw new HttpError(413, `text over ${TEXT_MAX} characters`);
  return asSaid ? raw : raw.trim();
}

async function snoozeUntil(req: Request, now: number): Promise<string> {
  const body = (await req.json().catch(() => ({}))) as { until?: unknown; hours?: unknown };
  if (typeof body.until === "string" && Date.parse(body.until) > now) return new Date(Date.parse(body.until)).toISOString();
  const hours = typeof body.hours === "number" && body.hours > 0 && body.hours <= 24 * 30 ? body.hours : SNOOZE_DEFAULT_H;
  return new Date(now + hours * 3_600_000).toISOString();
}

export function startGateway(opts: GatewayOptions): Gateway {
  const log = opts.log ?? ((entry: object) => console.log(JSON.stringify({ at: new Date().toISOString(), ...entry })));
  let shell: Shell = emptyShell();
  let status: ConnectionStatus = "connecting";
  const reads = new Map<ThreadId, Read>();
  const reading = new Set<string>();
  const suggestions = new Map<ThreadId, Suggestion | null>();
  const suggestionSubs = new Map<ThreadId, () => void>();
  const digests = new Map<ThreadId, Digest>();
  const digestSubs = new Map<ThreadId, () => void>();
  const digestLink = opts.digest;
  const digester = digestWatcher(() => digestLink ?? null, { log: (msg) => log({ event: "digest-unreachable", error: msg }) });
  const listeners = new Set<(deck: Deck) => void>();
  let last = "";
  let wake = loadWake(opts.wakeFile, (line) => log({ event: "wake", error: line }));

  const current = () => deckOf({ shell, reads, suggestions, digests, status }, Date.now());

  /** Tells every listener when the deck changed. */
  function changed() {
    const deck = current();
    const json = JSON.stringify(deck);
    if (json === last) return;
    last = json;
    for (const l of listeners) l(deck);
  }

  /** Reads each waiting thread's latest stop once, and follows its suggestion while it waits. */
  function follow() {
    const waits = waiting(shell, Date.now());
    for (const t of waits) {
      const at = stoppedAt(t);
      const key = `${t.id}@${at}`;
      if (reads.get(t.id)?.at !== at && !reading.has(key)) {
        reading.add(key);
        timeout(client.readThread(t.id), READ_MS)
          .then((feed: ThreadFeed) => feed, (err) => (log({ event: "read-failed", threadId: t.id, error: String(err) }), null))
          .then((feed) => {
            reading.delete(key);
            reads.set(t.id, { at, feed });
            changed();
          });
      }
      if (!suggestionSubs.has(t.id)) {
        suggestionSubs.set(
          t.id,
          client.subscribeSuggestion(t.id, (s) => {
            suggestions.set(t.id, s);
            changed();
          }),
        );
      }
    }
    for (const t of waits) {
      if (!digestLink || digestSubs.has(t.id)) continue;
      digestSubs.set(t.id, digester.watch(t.id, (d) => (digests.set(t.id, d), changed())));
    }
    const ids = new Set(waits.map((t) => t.id));
    for (const [id, stop] of suggestionSubs) {
      if (ids.has(id)) continue;
      stop();
      suggestionSubs.delete(id);
      suggestions.delete(id);
    }
    for (const [id, stop] of digestSubs) {
      if (ids.has(id)) continue;
      stop();
      digestSubs.delete(id);
      digests.delete(id);
    }
    for (const id of reads.keys()) if (!shell.threads.has(id)) reads.delete(id);
  }

  const client: T3Client = connectT3({
    origin: opts.t3.origin,
    token: opts.t3.token,
    onStatus(s) {
      status = s;
      log({ event: "t3", status: s });
      changed();
    },
    onRefused: () => log({ event: "t3-refused", hint: "the gateway's T3 token was turned away" }),
    onShellItems(items) {
      shell = applyShellItems(shell, onlyTitled(items, opts.only));
      follow();
      changed();
    },
  });
  // Snoozes end on the clock, not on an event.
  const clock = setInterval(() => (follow(), changed()), CLOCK_MS);

  /** A thread the fence lets the gateway touch. */
  function reachable(threadId: string) {
    const t = shell.threads.get(threadId);
    if (!t) throw new HttpError(404, `no thread ${threadId} here${opts.only ? ` titled "${opts.only}..."` : ""}`);
    return t;
  }

  async function say(threadId: ThreadId, text: string): Promise<Result> {
    const { delivery } = await client.sendMessage({ threadId, text });
    return delivery === "unknown" ? "sent" : delivery;
  }

  /** One T-3PO at a time, so two quick words never make two of them. */
  let t3poQueue: Promise<unknown> = Promise.resolve();
  function sayT3po(text: string): Promise<{ result: Result; threadId: ThreadId; created: boolean }> {
    const job = t3poQueue.then(async () => {
      const { threadId, created } = await ensureT3po(client, { threads: shell.threads.values(), name: opts.t3poName });
      if (created) {
        const until = Date.now() + T3PO_SHOW_MS;
        while (findT3po(shell.threads.values(), opts.t3poName)?.id !== threadId && Date.now() < until) await Bun.sleep(100);
      }
      return { result: await say(threadId, text), threadId, created };
    });
    t3poQueue = job.catch(() => {});
    return job;
  }

  /**
   * The door: dictated text from any tool on the tailnet. An address sends the rest to T-3PO; the
   * rest comes back untouched and nothing is sent. Unaddressed text is never logged.
   */
  async function door(text: string): Promise<{ routed: "t3po" | "none"; text: string; sent: boolean }> {
    const addressed = addressOf(text, wake);
    if (addressed.to === "none") return { routed: "none", text, sent: false };
    if (!addressed.text) return { routed: "t3po", text: "", sent: false };
    await sayT3po(addressed.text);
    return { routed: "t3po", text: addressed.text, sent: true };
  }

  /** T-3PO's own Undo: stops and archives what its latest run launched, each proven by its first message. */
  async function undo(): Promise<{ undone: { threadId: ThreadId; title: string }[] }> {
    const t3po = findT3po(shell.threads.values(), opts.t3poName);
    if (!t3po) return { undone: [] };
    // Titles first: an archived thread leaves the shell.
    const threads = [...shell.threads.values()];
    const ids = await undoLaunches(client, t3po, threads);
    return { undone: ids.map((id) => ({ threadId: id, title: threads.find((t) => t.id === id)?.title ?? "" })) };
  }

  async function answer(threadId: ThreadId, text: string): Promise<Result> {
    const t = reachable(threadId);
    const request = t.pendingRuntimeRequest;
    if (request?.kind !== "user_input") throw new HttpError(409, "no question is waiting on this thread");
    const feed = await timeout(client.readThread(threadId), READ_MS);
    const pending = feed.pending;
    if (pending?.kind !== "question" || pending.id !== request.id) throw new HttpError(409, "the question changed; look again");
    const resolved = resolveAnswer(pending.questions, text);
    if ("error" in resolved) throw new HttpError(409, resolved.error);
    await client.run(answerQuestion(threadId, pending.id, resolved.answers));
    return "answered";
  }

  type Route = (req: Request, id: string) => Promise<object>;
  const threadRoutes: Record<string, Route> = {
    say: async (req, id) => (reachable(id), { result: await say(id, await textOf(req)) }),
    answer: async (req, id) => ({ result: await answer(id, await textOf(req)) }),
    snooze: async (req, id) => {
      reachable(id);
      const until = await snoozeUntil(req, Date.now());
      await client.run(snoozeThread(id, until));
      return { result: "snoozed", until };
    },
    settle: async (_req, id) => (reachable(id), await client.run(settleThread(id)), { result: "settled" }),
  };

  function events(): Response {
    let stop = () => {};
    const stream = new ReadableStream<string>({
      start(controller) {
        const write = (chunk: string) => {
          try {
            controller.enqueue(chunk);
          } catch {
            stop();
          }
        };
        const send = (deck: Deck) => write(`event: deck\ndata: ${JSON.stringify(deck)}\n\n`);
        const ping = setInterval(() => write(": keep-alive\n\n"), KEEPALIVE_MS);
        listeners.add(send);
        stop = () => {
          clearInterval(ping);
          listeners.delete(send);
        };
        write("retry: 3000\n\n");
        send(current());
      },
      cancel: () => stop(),
    });
    return new Response(stream, {
      headers: { "content-type": "text/event-stream", "cache-control": "no-store", "x-accel-buffering": "no" },
    });
  }

  const server = Bun.serve({
    hostname: opts.host ?? "127.0.0.1",
    port: opts.port ?? 0,
    idleTimeout: 60,
    async fetch(req) {
      if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
      const res = await respond(req);
      for (const [k, v] of Object.entries(CORS)) res.headers.set(k, v);
      return res;
    },
  });

  async function respond(req: Request): Promise<Response> {
      const url = new URL(req.url);
      // Tailscale Serve mounts the gateway on a path and may or may not strip it, so route on what follows /v1.
      const path = url.pathname.slice(Math.max(0, url.pathname.indexOf("/v1/")));
      const auth = req.headers.get("authorization") ?? "";
      if (!(await admit(req, opts.trust ?? null, () => sameSecret(auth.replace(/^Bearer\s+/i, ""), opts.secret)))) return Response.json({ error: "unauthorized" }, { status: 401 });
      try {
        if (req.method === "GET" && path === "/v1/deck") return Response.json(current(), { headers: { "cache-control": "no-store" } });
        if (req.method === "GET" && path === "/v1/events") return events();
        if (req.method === "GET" && path === "/v1/wake") return Response.json({ phrases: wake });
        if (req.method === "PUT" && path === "/v1/wake") {
          const parsed = parseWakePhrases(((await req.json().catch(() => null)) as { phrases?: unknown } | null)?.phrases);
          if (!parsed.ok) throw new HttpError(400, parsed.reason);
          saveWake(opts.wakeFile, parsed.phrases);
          wake = parsed.phrases;
          log({ event: "wake.set", phrases: wake.length });
          return Response.json({ phrases: wake });
        }
        if (req.method === "POST" && path === "/v1/say") {
          const out = await door(await textOf(req, { asSaid: true }));
          log({ event: "say", routed: out.routed, sent: out.sent });
          return Response.json(out);
        }
        if (req.method === "POST" && path === "/v1/t3po/undo") {
          const out = await undo();
          log({ event: "t3po.undo", undone: out.undone.map((u) => u.threadId) });
          return Response.json(out);
        }
        if (req.method === "POST" && path === "/v1/t3po/say") {
          const out = await sayT3po(await textOf(req));
          log({ event: "t3po.say", ...out });
          return Response.json(out);
        }
        const m = /^\/v1\/threads\/([^/]+)\/(\w+)$/.exec(path);
        const route = m && req.method === "POST" ? threadRoutes[m[2]!] : undefined;
        if (!route) return Response.json({ error: "not found" }, { status: 404 });
        const threadId = decodeURIComponent(m![1]!);
        const out = await route(req, threadId);
        log({ event: `thread.${m![2]}`, threadId, ...out });
        return Response.json({ threadId, ...out });
      } catch (err) {
        const status = err instanceof HttpError ? err.status : 502;
        log({ event: "error", path, status, error: String(err) });
        return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status });
      }
  }

  return {
    url: `http://${server.hostname}:${server.port}`,
    deck: current,
    stop() {
      clearInterval(clock);
      for (const stop of suggestionSubs.values()) stop();
      for (const stop of digestSubs.values()) stop();
      listeners.clear();
      server.stop(true);
      client.close();
    },
  };
}
