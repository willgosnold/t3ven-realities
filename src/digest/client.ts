// The app's link to the digest service: digests of the threads a screen watches, now and as they
// come. The only app code that talks to the service. A digest never gates anything: with the
// service unreachable, slow or off, nothing arrives and the screens keep the reply's first lines.
import type { ThreadId } from "../t3/types.ts";
import { decodeDigest, type Digest } from "./digest.ts";

/** Where the service is and the T3 bearer token it checks. */
export interface DigestEndpoint {
  /** The service's base, such as `https://bob.tail1234.ts.net/digest`. */
  url: string;
  token: string;
}

export interface DigestWatcher {
  /** `fn` gets the thread's digest now, if there is one, and each new one, until the returned stop. */
  watch(threadId: ThreadId, fn: (digest: Digest) => void): () => void;
  /** The endpoint changed: drop what was read and connect again if anything watches. */
  reset(): void;
}

/** One server-sent event. */
export interface SseEvent {
  event: string;
  data: string;
}

/** The complete events in `buffer`, and what is left of an event still arriving. */
export function parseSse(buffer: string): { events: SseEvent[]; rest: string } {
  const blocks = buffer.replace(/\r\n?/g, "\n").split("\n\n");
  const rest = blocks.pop() ?? "";
  const events = blocks.flatMap((block): SseEvent[] => {
    let event = "message";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    }
    return data.length ? [{ event, data: data.join("\n") }] : [];
  });
  return { events, rest };
}

const READ_MS = 4000;
const RETRY_MS = [2000, 5000, 15_000, 30_000];

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const base = (url: string) => url.replace(/\/+$/, "");
const auth = (e: DigestEndpoint) => ({ authorization: `Bearer ${e.token}` });

async function getJson(e: DigestEndpoint, path: string, fetchFn: Fetch, init?: RequestInit): Promise<unknown> {
  const res = await fetchFn(`${base(e.url)}${path}`, { ...init, headers: { ...auth(e), ...init?.headers }, signal: AbortSignal.timeout(READ_MS) });
  if (!res.ok) throw new Error(`digest service answered ${res.status}`);
  return res.json();
}

export function digestWatcher(endpoint: () => DigestEndpoint | null, opts: { fetch?: Fetch; log?(msg: string): void } = {}): DigestWatcher {
  const fetchFn: Fetch = opts.fetch ?? ((input, init) => fetch(input, init));
  const log = opts.log ?? (() => {});
  const watchers = new Map<ThreadId, Set<(d: Digest) => void>>();
  const latest = new Map<ThreadId, Digest>();
  let stream: AbortController | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;

  /** Hands a digest to its watchers, once: a read after a reconnect repeats what the stream sent. */
  function deliver(d: Digest) {
    if (JSON.stringify(latest.get(d.threadId)) === JSON.stringify(d)) return;
    latest.set(d.threadId, d);
    for (const fn of watchers.get(d.threadId) ?? []) fn(d);
  }

  async function read(ids: readonly ThreadId[]) {
    const e = endpoint();
    if (!e || !ids.length) return;
    const body = (await getJson(e, `/v1/digest?threads=${ids.map(encodeURIComponent).join(",")}`, fetchFn).catch(() => null)) as { digests?: unknown } | null;
    for (const d of Array.isArray(body?.digests) ? body.digests : []) {
      const digest = decodeDigest(d);
      if (digest && watchers.has(digest.threadId)) deliver(digest);
    }
  }

  /** Follows the stream of new digests while anything watches, reconnecting after a pause. */
  async function follow() {
    const e = endpoint();
    if (stream || !e || !watchers.size) return;
    const abort = new AbortController();
    stream = abort;
    try {
      const res = await fetchFn(`${base(e.url)}/v1/events`, { headers: auth(e), signal: abort.signal });
      if (!res.ok || !res.body) throw new Error(`digest events answered ${res.status}`);
      failures = 0;
      // Digests made while the stream was down come with this read.
      void read([...watchers.keys()]);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const parsed = parseSse(buffer + value);
        buffer = parsed.rest;
        for (const ev of parsed.events) {
          if (ev.event !== "digest") continue;
          let v: unknown = null;
          try {
            v = JSON.parse(ev.data);
          } catch {}
          const digest = decodeDigest(v);
          if (digest) deliver(digest);
        }
      }
    } catch (err) {
      if (!abort.signal.aborted && failures === 0) log(`digest service: ${String(err)}`);
    } finally {
      if (stream === abort) {
        stream = null;
        if (!abort.signal.aborted && watchers.size) {
          retry = setTimeout(() => void follow(), RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]);
          failures++;
        }
      }
    }
  }

  function close() {
    clearTimeout(retry);
    retry = undefined;
    stream?.abort();
    stream = null;
  }

  return {
    watch(threadId, fn) {
      let set = watchers.get(threadId);
      if (!set) watchers.set(threadId, (set = new Set()));
      set.add(fn);
      const known = latest.get(threadId);
      if (known) queueMicrotask(() => set!.has(fn) && fn(known));
      void read([threadId]);
      void follow();
      return () => {
        set!.delete(fn);
        if (!set!.size) watchers.delete(threadId);
        if (!watchers.size) close();
      };
    },
    reset() {
      close();
      latest.clear();
      failures = 0;
      void read([...watchers.keys()]);
      void follow();
    },
  };
}

/** The models the service can write digests with, and `off` for none. */
export const DIGEST_MODELS = ["haiku", "sonnet", "opus", "off"] as const;
export type DigestModel = (typeof DIGEST_MODELS)[number];
/** What the service runs before the operator picks. docs/DIGEST.md says why. */
export const DIGEST_DEFAULT_MODEL: DigestModel = "sonnet";

/** How hard the model thinks over each digest. Low keeps a card's lines a few seconds behind its turn. */
export const DIGEST_EFFORTS = ["low", "medium", "high"] as const;
export type DigestEffort = (typeof DIGEST_EFFORTS)[number];
export const DIGEST_DEFAULT_EFFORT: DigestEffort = "low";

export interface DigestSettings {
  model: DigestModel;
  /** Absent from a service older than the setting, which runs at low. */
  effort?: DigestEffort;
}

const decodeSettings = (v: unknown): DigestSettings | null => {
  const { model, effort } = (v ?? {}) as { model?: unknown; effort?: unknown };
  if (!DIGEST_MODELS.includes(model as DigestModel)) return null;
  return DIGEST_EFFORTS.includes(effort as DigestEffort) ? { model: model as DigestModel, effort: effort as DigestEffort } : { model: model as DigestModel };
};

/** The service's settings, which live on the service so every client sees the same. */
export async function readDigestSettings(e: DigestEndpoint, fetchFn: Fetch = fetch): Promise<DigestSettings> {
  const s = decodeSettings(await getJson(e, "/v1/settings", fetchFn));
  if (!s) throw new Error("the digest service sent no settings");
  return s;
}

/** Changes the model, the effort, or both. */
export async function writeDigestSettings(e: DigestEndpoint, settings: Partial<DigestSettings>, fetchFn: Fetch = fetch): Promise<DigestSettings> {
  const body = JSON.stringify(settings);
  const s = decodeSettings(await getJson(e, "/v1/settings", fetchFn, { method: "PUT", body, headers: { "content-type": "application/json" } }));
  if (!s) throw new Error("the digest service sent no settings");
  return s;
}
