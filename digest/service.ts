// The digest service: watches T3's shell with a read-only session, and when a card on Now stops
// with a finished or failed turn, writes that turn's digest: free when the reply fits or holds an
// old HUD block, else one model call. Serves digests to whoever can read the threads on T3.
// See docs/DIGEST.md.
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { DIGEST_DEFAULT_EFFORT, DIGEST_EFFORTS, DIGEST_MODELS, type DigestEffort, type DigestModel, type DigestSettings } from "../src/digest/client.ts";
import { decodeDigest, freeDigest, type Digest } from "../src/digest/digest.ts";
import { applyShellItems, attention, deck, emptyShell, type Shell } from "../src/hud/shell.ts";
import { connectT3, type T3Client } from "../src/t3/client.ts";
import { onlyTitled } from "../src/t3/filter.ts";
import type { ConnectionStatus, ThreadId } from "../src/t3/types.ts";
import { writeDigest, type Summarize } from "./model.ts";
import { caller, funnelRefused, type Trust } from "../tailnet/trust.ts";

export interface DigestOptions {
  /** A read-only T3 session: the service never acts on a thread. */
  t3: { origin: string; token: string };
  host?: string;
  port?: number;
  /** A title prefix. With one set, only threads titled with it are digested or served. */
  only: string;
  summarize: Summarize;
  /** Where the operator's model and effort live, mode 0600. */
  settingsFile: string;
  /** Where the digests outlive a restart, mode 0600, beside the settings. Absent: memory only. */
  digestsFile?: string;
  /** The model before the operator picks one. */
  defaultModel: DigestModel;
  /** The operator, who needs no token through Tailscale Serve. Null or absent: the token only. */
  trust?: Trust | null;
  /** Whether a bearer token may read threads on T3. Default: ask T3's `/api/auth/session`. */
  checkToken?(token: string): Promise<boolean>;
  log?(entry: object): void;
  now?(): number;
}

export interface DigestStatus {
  version: 1;
  t3: ConnectionStatus;
  model: DigestModel;
  effort: DigestEffort;
  /** Model calls made, and how many failed to run or broke the contract. */
  calls: number;
  failures: number;
  rejected: number;
  /** Digests that needed no call: the reply fit, or held an old block. */
  free: number;
  digests: number;
  queued: number;
  running: number;
}

export interface DigestService {
  url: string;
  status(): DigestStatus;
  stop(): void;
}

/** At most this many model calls at once. */
const CALLS = 2;
/** A turn that ended longer ago than this gets no model call. */
const MAX_AGE_MS = 24 * 3_600_000;
const TOKEN_OK_MS = 5 * 60_000;
const TOKEN_NO_MS = 30_000;
const KEEPALIVE_MS = 15_000;
const CLOCK_MS = 30_000;
const READ_MS = 8_000;

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const timeout = <T>(p: Promise<T>, ms: number): Promise<T> =>
  Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms))]);

/** The operator's choices, each one missing or unknown taken from the default. */
export function loadSettings(file: string, fallback: DigestModel): Required<DigestSettings> {
  let v: { model?: unknown; effort?: unknown } = {};
  try {
    v = JSON.parse(readFileSync(file, "utf8")) as typeof v;
  } catch {}
  return {
    model: DIGEST_MODELS.includes(v.model as DigestModel) ? (v.model as DigestModel) : fallback,
    effort: DIGEST_EFFORTS.includes(v.effort as DigestEffort) ? (v.effort as DigestEffort) : DIGEST_DEFAULT_EFFORT,
  };
}

/** A private file, replaced whole so a crash mid-write leaves the old one. */
function savePrivate(file: string, body: unknown) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(body) + "\n", { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, file);
}

/** A digest and when it was written. */
interface Kept {
  digest: Digest;
  at: number;
}

/** The digests a previous run kept, each written within a day of `now`. */
function loadKept(file: string | undefined, now: number): Map<ThreadId, Kept> {
  const kept = new Map<ThreadId, Kept>();
  if (!file) return kept;
  try {
    const v = JSON.parse(readFileSync(file, "utf8")) as { digests?: unknown };
    for (const raw of Array.isArray(v.digests) ? v.digests : []) {
      const digest = decodeDigest(raw);
      const at = (raw as { at?: unknown }).at;
      if (digest && typeof at === "number" && now - at <= MAX_AGE_MS) kept.set(digest.threadId, { digest, at });
    }
  } catch {}
  return kept;
}

/** The settings after a `PUT`: a model, an effort, or both, each one sent known. */
function changed(now: Required<DigestSettings>, raw: unknown): Required<DigestSettings> {
  const body = (raw ?? {}) as { model?: unknown; effort?: unknown };
  if (body.model === undefined && body.effort === undefined) throw new HttpError(400, "send a model, an effort, or both");
  if (body.model !== undefined && !DIGEST_MODELS.includes(body.model as DigestModel)) throw new HttpError(400, `model is one of ${DIGEST_MODELS.join(", ")}`);
  if (body.effort !== undefined && !DIGEST_EFFORTS.includes(body.effort as DigestEffort)) throw new HttpError(400, `effort is one of ${DIGEST_EFFORTS.join(", ")}`);
  return { model: (body.model as DigestModel | undefined) ?? now.model, effort: (body.effort as DigestEffort | undefined) ?? now.effort };
}

/** T3's own answer to "may this token read threads?": a live session with the read scope. */
export function t3TokenCheck(origin: string): (token: string) => Promise<boolean> {
  return async (token) => {
    const res = await fetch(`${origin.replace(/\/+$/, "")}/api/auth/session`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) });
    if (res.status === 401 || res.status === 403) return false;
    if (!res.ok) throw new Error(`T3 answered ${res.status}`);
    const body = (await res.json()) as { authenticated?: unknown; scopes?: unknown };
    return body.authenticated === true && Array.isArray(body.scopes) && body.scopes.includes("orchestration:read");
  };
}

/** One turn on its way to a digest. */
interface Job {
  threadId: ThreadId;
  runId: string;
  stoppedAt: string;
  phase: "reading" | "waiting" | "calling" | "done";
  turn?: Parameters<Summarize>[0];
}

export function startDigest(opts: DigestOptions): DigestService {
  const log = opts.log ?? ((entry: object) => console.log(JSON.stringify({ at: new Date().toISOString(), ...entry })));
  const now = opts.now ?? Date.now;
  const checkToken = opts.checkToken ?? t3TokenCheck(opts.t3.origin);
  let { model, effort } = loadSettings(opts.settingsFile, opts.defaultModel);
  let shell: Shell = emptyShell();
  let t3: ConnectionStatus = "connecting";
  const kept = loadKept(opts.digestsFile, now());
  const digests = new Map<ThreadId, Digest>([...kept].map(([id, k]) => [id, k.digest]));
  const writtenAt = new Map<ThreadId, number>([...kept].map(([id, k]) => [id, k.at]));
  /** Until the first shell arrives, no thread is known, so none of the kept digests may be dropped. */
  let synced = false;
  const jobs = new Map<string, Job>();
  const counts = { calls: 0, failures: 0, rejected: 0, free: 0 };
  let cliWarned = false;
  const listeners = new Set<(d: Digest) => void>();
  const tokens = new Map<string, { ok: boolean; until: number }>();

  const keyOf = (threadId: string, runId: string) => `${threadId}@${runId}`;

  /** Keeps the digests across a restart. A write that fails only costs the calls after the next one. */
  function persist() {
    if (!opts.digestsFile) return;
    try {
      savePrivate(opts.digestsFile, { version: 1, digests: [...digests.values()].map((d) => ({ ...d, at: writtenAt.get(d.threadId) ?? now() })) });
    } catch (err) {
      log({ event: "digests-not-kept", error: String(err) });
    }
  }

  function store(d: Digest, ms: number) {
    digests.set(d.threadId, d);
    writtenAt.set(d.threadId, now());
    persist();
    log({ event: "digest", threadId: d.threadId, runId: d.runId, source: d.source, ms });
    for (const l of listeners) l(d);
  }

  /** The cards that may need a digest: finished or failed, top level, ended within a day. */
  function scan() {
    const cards = deck({ shell, now: now(), away: new Set() });
    const live = new Set<string>();
    for (const t of cards) {
      if ("?!".includes(attention(t).glyph) || !t.latestRunId) continue;
      const ended = Date.parse(t.latestRunCompletedAt ?? t.updatedAt);
      if (now() - ended > MAX_AGE_MS) continue;
      const key = keyOf(t.id, t.latestRunId);
      live.add(key);
      if (jobs.has(key) || digests.get(t.id)?.runId === t.latestRunId) continue;
      const job: Job = { threadId: t.id, runId: t.latestRunId, stoppedAt: t.latestRunCompletedAt ?? t.updatedAt, phase: "reading" };
      jobs.set(key, job);
      void read(job);
    }
    // A card that left (settled, archived, started again) needs nothing more.
    for (const [key, job] of jobs) if (!live.has(key) && job.phase !== "calling") jobs.delete(key);
    const had = digests.size;
    for (const id of digests.keys()) {
      if ((synced && !shell.threads.has(id)) || now() - (writtenAt.get(id) ?? 0) > MAX_AGE_MS) {
        digests.delete(id);
        writtenAt.delete(id);
      }
    }
    if (digests.size !== had) persist();
    pump();
  }

  async function read(job: Job) {
    const t0 = now();
    const turn = await timeout(client.readLastTurn(job.threadId), READ_MS).catch((err) => (log({ event: "read-failed", threadId: job.threadId, error: String(err) }), null));
    if (!turn || turn.runId !== job.runId || !turn.reply || (turn.status !== "completed" && turn.status !== "failed")) return void (job.phase = "done");
    const free = freeDigest(turn.reply);
    if (free) {
      job.phase = "done";
      counts.free++;
      return store({ threadId: job.threadId, runId: job.runId, ...free }, now() - t0);
    }
    job.turn = { request: turn.request, status: turn.status, reply: turn.reply };
    job.phase = "waiting";
    pump();
  }

  /** Starts calls for waiting turns, newest card first, at most CALLS at once. Nothing while off. */
  function pump() {
    if (model === "off") return;
    const running = [...jobs.values()].filter((j) => j.phase === "calling").length;
    const waiting = [...jobs.values()].filter((j) => j.phase === "waiting").sort((a, b) => b.stoppedAt.localeCompare(a.stoppedAt));
    for (const job of waiting.slice(0, Math.max(0, CALLS - running))) void call(job, model);
  }

  async function call(job: Job, m: Exclude<DigestModel, "off">) {
    job.phase = "calling";
    counts.calls++;
    const t0 = now();
    try {
      const { lines, calls } = await writeDigest(opts.summarize, job.turn!, m, effort);
      counts.calls += calls - 1;
      if (lines) store({ threadId: job.threadId, runId: job.runId, lines, source: "model" }, now() - t0);
      else {
        counts.rejected++;
        log({ event: "rejected", threadId: job.threadId, runId: job.runId, model: m });
      }
      cliWarned = false;
    } catch (err) {
      counts.failures++;
      // Once until a call works again, so a missing login is said and not repeated per turn.
      if (!cliWarned) log({ event: "model-failed", model: m, error: String(err).slice(0, 300), hint: "Is the Claude Code CLI installed and logged in for this process?" });
      cliWarned = true;
    } finally {
      job.phase = "done";
      pump();
    }
  }

  const client: T3Client = connectT3({
    origin: opts.t3.origin,
    token: opts.t3.token,
    onStatus(s) {
      t3 = s;
      log({ event: "t3", status: s });
    },
    onRefused: () => log({ event: "t3-refused", hint: "the digest service's T3 token was turned away" }),
    onShellItems(items) {
      shell = applyShellItems(shell, onlyTitled(items, opts.only));
      synced ||= items.some((i) => i.kind === "snapshot");
      scan();
    },
  });
  const clock = setInterval(scan, CLOCK_MS);

  async function authorize(req: Request) {
    if (caller(req.headers, opts.trust ?? null).kind === "operator") return;
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!token) throw new HttpError(401, "send your T3 bearer token");
    const key = createHash("sha256").update(token).digest("hex");
    const known = tokens.get(key);
    if (known && known.until > now()) {
      if (!known.ok) throw new HttpError(401, "T3 does not let this token read threads");
      return;
    }
    let ok: boolean;
    try {
      ok = await checkToken(token);
    } catch (err) {
      throw new HttpError(503, `could not ask T3 about the token: ${String(err)}`);
    }
    tokens.set(key, { ok, until: now() + (ok ? TOKEN_OK_MS : TOKEN_NO_MS) });
    if (!ok) throw new HttpError(401, "T3 does not let this token read threads");
  }

  /** The latest digest of each thread still in the shell, for threads the fence lets through. */
  const current = (ids?: ReadonlySet<string>) => [...digests.values()].filter((d) => shell.threads.has(d.threadId) && (!ids || ids.has(d.threadId)));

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
        const send = (d: Digest) => write(`event: digest\ndata: ${JSON.stringify(d)}\n\n`);
        const ping = setInterval(() => write(": keep-alive\n\n"), KEEPALIVE_MS);
        listeners.add(send);
        stop = () => {
          clearInterval(ping);
          listeners.delete(send);
        };
        write("retry: 5000\n\n");
        for (const d of current()) send(d);
      },
      cancel: () => stop(),
    });
    return new Response(stream, { headers: { ...CORS, "content-type": "text/event-stream", "cache-control": "no-store", "x-accel-buffering": "no" } });
  }

  const status = (): DigestStatus => {
    const all = [...jobs.values()];
    return {
      version: 1, t3, model, effort, ...counts, digests: digests.size,
      queued: all.filter((j) => j.phase === "waiting").length,
      running: all.filter((j) => j.phase === "calling").length,
    };
  };

  const server = Bun.serve({
    hostname: opts.host ?? "127.0.0.1",
    port: opts.port ?? 0,
    idleTimeout: 60,
    async fetch(req) {
      if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
      if (caller(req.headers, opts.trust ?? null).kind === "funnel") return funnelRefused();
      const url = new URL(req.url);
      // Tailscale Serve mounts the service on /digest and may or may not strip it.
      const path = url.pathname.slice(Math.max(0, url.pathname.indexOf("/v1/")));
      const json = (body: unknown, s = 200) => Response.json(body, { status: s, headers: { ...CORS, "cache-control": "no-store" } });
      try {
        // Counts only, no thread text: open, so `scripts/services.sh status` can read it.
        if (req.method === "GET" && path === "/v1/status") return json(status());
        await authorize(req);
        if (req.method === "GET" && path === "/v1/digest") {
          const ids = new Set((url.searchParams.get("threads") ?? "").split(",").filter(Boolean));
          return json({ digests: current(ids) });
        }
        if (req.method === "GET" && path === "/v1/events") return events();
        const settings = () => json({ model, effort, models: DIGEST_MODELS, efforts: DIGEST_EFFORTS });
        if (path === "/v1/settings" && req.method === "GET") return settings();
        if (path === "/v1/settings" && req.method === "PUT") {
          ({ model, effort } = changed({ model, effort }, await req.json().catch(() => null)));
          savePrivate(opts.settingsFile, { model, effort });
          log({ event: "settings", model, effort });
          scan();
          return settings();
        }
        return json({ error: "not found" }, 404);
      } catch (err) {
        const s = err instanceof HttpError ? err.status : 500;
        if (s >= 500) log({ event: "error", path, status: s, error: String(err) });
        return json({ error: err instanceof Error ? err.message : String(err) }, s);
      }
    },
  });

  for (const f of [opts.settingsFile, opts.digestsFile]) if (f && existsSync(f)) chmodSync(f, 0o600);
  return {
    url: `http://${server.hostname}:${server.port}`,
    status,
    stop() {
      clearInterval(clock);
      listeners.clear();
      server.stop(true);
      client.close();
    },
  };
}

/** Bearer requests from any page: the app runs in the Even app's WebView and in pocket. No cookies. */
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, PUT, OPTIONS",
};
