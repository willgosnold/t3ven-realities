// The phone's gateway to T3: the deck as JSON and server-sent events, and the few things the
// phone can do to a thread. Holds the T3 protocol so the Android app holds none. See docs/ANDROID.md.
// Like the glasses app, it holds a client on every machine the home T3 links to, so the deck
// holds every machine's threads and each action runs on the thread's own machine (docs/MACHINES.md).
import { timingSafeEqual } from "node:crypto";
import { digestWatcher } from "../src/digest/client.ts";
import type { Digest } from "../src/digest/digest.ts";
import { createMachines, type Machines as MachineLinks } from "../src/app/machines.ts";
import type { Origin, Store } from "../src/config/session.ts";
import { applyShellItems, emptyShell, mergeMachines, stoppedAt, type Shell } from "../src/hud/shell.ts";
import { connectT3, type T3Client } from "../src/t3/client.ts";
import { answerQuestion, settleThread, snoozeThread } from "../src/t3/commands.ts";
import { onlyTitled } from "../src/t3/filter.ts";
import { moveThread } from "../src/t3/move.ts";
import { HOME_MACHINE, type ConnectionStatus, type Machine, type MachineId, type ShellItem, type Suggestion, type ThreadFeed, type ThreadId, type ThreadShell } from "../src/t3/types.ts";
import { ensureT3po, findT3po } from "../src/t3po/t3po.ts";
import { undoLaunches } from "../src/t3po/undo.ts";
import { addressOf } from "../src/voice/address.ts";
import { wakeStore } from "./wake.ts";
import { deckOf, resolveAnswer, waiting, type Deck, type Read } from "./deck.ts";
import type { Hub } from "../tailnet/machines.ts";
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
  /**
   * The home T3's links (tailnet/machines.ts), for every other machine's threads. Absent: the home
   * machine alone.
   */
  hub?: Hub;
  /** Where the sessions on the other machines are kept. Absent: in memory, so a restart pairs again. */
  machinesStore?: Store;
  log?(entry: object): void;
}

export interface Gateway {
  url: string;
  /** The deck as the phone would get it now. */
  deck(): Deck;
  stop(): void;
}

/** What an action did. `steered`, `started` and `queued` are T3's own words for a sent message. */
export type Result = "steered" | "started" | "queued" | "sent" | "answered" | "snoozed" | "settled" | "moved" | "moving";

const KEEPALIVE_MS = 15_000;
const CLOCK_MS = 30_000;
const READ_MS = 5_000;
const TEXT_MAX = 8_000;
const SNOOZE_DEFAULT_H = 1;
const T3PO_SHOW_MS = 5_000;
/** How often the gateway asks the home T3 for its links, besides when its socket goes live. */
const MACHINES_MS = 5 * 60_000;
/** The home T3's links are asked in process, through `Hub`; this origin only names them for `createMachines`. */
const HUB = "http://hub.invalid" as Origin;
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

/** The words in a request, trimmed unless `asSaid`: the door hands unaddressed text back exactly as it came, JSON or plain. */
async function textOf(req: Request, { asSaid = false } = {}): Promise<string> {
  // A shell tool sends the words as plain text: no JSON to escape them in.
  const plain = asSaid && (req.headers.get("content-type") ?? "").startsWith("text/plain");
  const body = plain ? { text: await req.text() } : ((await req.json().catch(() => null)) as { text?: unknown } | null);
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

/** `createMachines` asks the hub over HTTP; the gateway asks the home T3 itself. */
function hubFetch(hub: Hub): (input: string, init?: RequestInit) => Promise<Response> {
  return async (input, init) => {
    const url = new URL(input);
    if (url.origin !== HUB) return fetch(input, init);
    if (url.pathname === "/t3ven/v1/machines") return Response.json({ machines: await hub.list() });
    const id = url.searchParams.get("id");
    if (url.pathname === "/t3ven/v1/machines/pair" && id) return Response.json(await hub.pair(id));
    return Response.json({ error: "no such route" }, { status: 404 });
  };
}

function memoryStore(): Store {
  const kept = new Map<string, string>();
  return { get: async (k) => kept.get(k) ?? null, set: async (k, v) => void kept.set(k, v) };
}

export function startGateway(opts: GatewayOptions): Gateway {
  const log = opts.log ?? ((entry: object) => console.log(JSON.stringify({ at: new Date().toISOString(), ...entry })));
  /** Each machine's own shell; `shell` is their merge, as the glasses' kernel keeps it. */
  const shells = new Map<MachineId, { machine: Machine; shell: Shell }>();
  let home: Machine = { id: HOME_MACHINE, label: "home" };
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
  const wake = wakeStore(opts.wakeFile, (line) => log({ event: "wake", detail: line }));

  const current = () => deckOf({ shell, reads, suggestions, digests, status }, Date.now());

  /** A machine's shell items, under the fence, merged into the one shell. */
  function shellItems(machine: Machine, items: ShellItem[]) {
    const prev = shells.get(machine.id)?.shell ?? emptyShell();
    shells.set(machine.id, { machine, shell: applyShellItems(prev, onlyTitled(items, opts.only)) });
    remerge();
  }
  function remerge() {
    shell = mergeMachines(shells);
    follow();
    changed();
  }
  const machineOf = (threadId: ThreadId): MachineId => shell.threads.get(threadId)?.machine?.id ?? HOME_MACHINE;
  const atHome = (t: ThreadShell) => (t.machine?.id ?? HOME_MACHINE) === HOME_MACHINE;
  /** The client of the machine the thread lives on. */
  function clientFor(threadId: ThreadId): T3Client {
    const id = machineOf(threadId);
    if (id === HOME_MACHINE) return client;
    const there = links?.client(id);
    if (!there) throw new HttpError(503, `${shell.threads.get(threadId)?.machine?.label ?? "that machine"} is not connected`);
    return there;
  }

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
        timeout(Promise.resolve().then(() => clientFor(t.id).readThread(t.id)), READ_MS)
          .then((feed: ThreadFeed) => feed, (err) => (log({ event: "read-failed", threadId: t.id, error: String(err) }), null))
          .then((feed) => {
            reading.delete(key);
            reads.set(t.id, { at, feed });
            changed();
          });
      }
      if (!suggestionSubs.has(t.id)) {
        let there: T3Client;
        try {
          there = clientFor(t.id);
        } catch {
          continue;
        }
        suggestionSubs.set(
          t.id,
          there.subscribeSuggestion(t.id, (s) => {
            suggestions.set(t.id, s);
            changed();
          }),
        );
      }
    }
    // The digest service reads the home machine's threads only.
    for (const t of waits) {
      if (!digestLink || digestSubs.has(t.id) || !atHome(t)) continue;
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
      if (s === "live") void links?.refresh();
    },
    onRefused: () => log({ event: "t3-refused", hint: "the gateway's T3 token was turned away" }),
    onShellItems: (items) => shellItems(home, items),
  });
  // The home machine's name, as T3 calls it, for its cards while the deck mixes machines.
  void fetch(`${opts.t3.origin}/.well-known/t3/environment`)
    .then((res) => res.json() as Promise<{ label?: unknown }>)
    .then((d) => {
      if (typeof d.label !== "string" || !d.label) return;
      home = { id: HOME_MACHINE, label: d.label };
      const mine = shells.get(HOME_MACHINE);
      if (mine) (shells.set(HOME_MACHINE, { ...mine, machine: home }), remerge());
    })
    .catch(() => {});

  /** The other machines, each on a session of the gateway's own from the home T3's link. */
  const links: MachineLinks | null = opts.hub
    ? createMachines({
        hub: HUB,
        store: opts.machinesStore ?? memoryStore(),
        fetch: hubFetch(opts.hub),
        now: Date.now,
        allowed: () => true,
        clientLabel: "T3ven gateway",
        connect: (session, on) => connectT3({ origin: session.origin, token: session.token, onStatus: on.status, onShellItems: on.items, onRefused: on.refused }),
        dispatch(msg) {
          if (msg.type === "t3.shell" && msg.machine) return shellItems(msg.machine, msg.items);
          if (msg.type === "machine.gone" && shells.delete(msg.id)) remerge();
        },
        changed: () => {},
        log: (line) => log({ event: "machines", detail: line }),
      })
    : null;
  // Snoozes end on the clock, not on an event; links come and go on theirs.
  const clock = setInterval(() => (follow(), changed()), CLOCK_MS);
  const linkClock = links ? setInterval(() => void links.refresh(), MACHINES_MS) : undefined;

  /** A thread the fence lets the gateway touch. */
  function reachable(threadId: string) {
    const t = shell.threads.get(threadId);
    if (!t) throw new HttpError(404, `no thread ${threadId} here${opts.only ? ` titled "${opts.only}..."` : ""}`);
    return t;
  }

  async function say(threadId: ThreadId, text: string, mode: "auto" | "queue" = "auto"): Promise<Result> {
    const { delivery } = await clientFor(threadId).sendMessage({ threadId, text, mode });
    return delivery === "unknown" ? "sent" : delivery;
  }

  /** One T-3PO at a time, so two quick words never make two of them. */
  let t3poQueue: Promise<unknown> = Promise.resolve();
  function sayT3po(text: string): Promise<{ result: Result; threadId: ThreadId; created: boolean }> {
    const job = t3poQueue.then(async () => {
      const { threadId, created } = await ensureT3po(client, { threads: [...shell.threads.values()].filter(atHome), name: opts.t3poName });
      if (created) {
        const until = Date.now() + T3PO_SHOW_MS;
        while (findT3po(shell.threads.values(), opts.t3poName)?.id !== threadId && Date.now() < until) await Bun.sleep(100);
      }
      // A T-3PO made just now is still reading its instructions, so the words wait for that turn.
      return { result: await say(threadId, text, created ? "queue" : "auto"), threadId, created };
    });
    t3poQueue = job.catch(() => {});
    return job;
  }

  /**
   * The door: dictated text from any tool on the tailnet. An address sends the rest to T-3PO; the
   * rest comes back untouched and nothing is sent. Unaddressed text is never logged.
   */
  async function door(text: string): Promise<{ routed: "t3po" | "none"; text: string; sent: boolean }> {
    const addressed = addressOf(text, wake.phrases());
    if (addressed.to === "none") return { routed: "none", text, sent: false };
    if (!addressed.text) return { routed: "t3po", text: "", sent: false };
    await sayT3po(addressed.text);
    return { routed: "t3po", text: addressed.text, sent: true };
  }

  /**
   * T-3PO's own Undo: stops and archives what its latest run launched, on whichever machine each
   * one is, each proven by its first message.
   */
  async function undo(): Promise<{ undone: { threadId: ThreadId; title: string; machine: string }[] }> {
    const t3po = findT3po([...shell.threads.values()].filter(atHome), opts.t3poName);
    if (!t3po) return { undone: [] };
    const undone = await undoLaunches((t) => clientFor(t.id), t3po, [...shell.threads.values()]);
    return { undone: undone.map((t) => ({ threadId: t.id, title: t.title, machine: (t.machine ?? home).label })) };
  }

  /** Moves a thread to another machine in the deck, named by its label or id, as T3 Code's Move does. */
  async function move(req: Request, threadId: ThreadId): Promise<{ result: Result; to: string; movedThreadId?: ThreadId }> {
    const t = reachable(threadId);
    const body = (await req.json().catch(() => null)) as { to?: unknown } | null;
    const named = typeof body?.to === "string" ? body.to.trim().toLowerCase() : "";
    if (!named) throw new HttpError(400, 'move where? send {"to": "<machine>"}');
    const known = [home, ...[...shells.values()].map((m) => m.machine)];
    const to = known.find((m) => m.id.toLowerCase() === named || m.label.toLowerCase() === named);
    if (!to) throw new HttpError(404, `no machine ${body?.to as string} in the deck`);
    if (to.id === (t.machine?.id ?? HOME_MACHINE)) throw new HttpError(409, `it is on ${to.label} already`);
    if (t.tags?.includes(opts.t3poName)) throw new HttpError(409, "T-3PO lives on the home machine");
    const out = await moveThread(clientFor(threadId), threadId, to.id === HOME_MACHINE ? { label: to.label } : { environmentId: to.id, label: to.label });
    if (out.kind === "refused") throw new HttpError(409, out.why);
    return out.kind === "moved" ? { result: "moved", to: out.to, movedThreadId: out.threadId } : { result: "moving", to: out.to };
  }

  async function answer(threadId: ThreadId, text: string): Promise<Result> {
    const t = reachable(threadId);
    const request = t.pendingRuntimeRequest;
    if (request?.kind !== "user_input") throw new HttpError(409, "no question is waiting on this thread");
    const there = clientFor(threadId);
    const feed = await timeout(there.readThread(threadId), READ_MS);
    const pending = feed.pending;
    if (pending?.kind !== "question" || pending.id !== request.id) throw new HttpError(409, "the question changed; look again");
    const resolved = resolveAnswer(pending.questions, text);
    if ("error" in resolved) throw new HttpError(409, resolved.error);
    await there.run(answerQuestion(threadId, pending.id, resolved.answers));
    return "answered";
  }

  type Route = (req: Request, id: string) => Promise<object>;
  const threadRoutes: Record<string, Route> = {
    say: async (req, id) => (reachable(id), { result: await say(id, await textOf(req)) }),
    answer: async (req, id) => ({ result: await answer(id, await textOf(req)) }),
    snooze: async (req, id) => {
      reachable(id);
      const until = await snoozeUntil(req, Date.now());
      await clientFor(id).run(snoozeThread(id, until));
      return { result: "snoozed", until };
    },
    settle: async (_req, id) => (reachable(id), await clientFor(id).run(settleThread(id)), { result: "settled" }),
    move,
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
        if (path === "/v1/wake") return wake.route(req);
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
      clearInterval(linkClock);
      links?.close();
      for (const stop of suggestionSubs.values()) stop();
      for (const stop of digestSubs.values()) stop();
      listeners.clear();
      server.stop(true);
      client.close();
    },
  };
}
