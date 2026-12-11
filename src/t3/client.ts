// The only module that touches fetch/WebSocket. Runs in the browser and under bun.
import { sendMessage, type SendMessageInput, type T3Request } from "./commands.ts";
import { decodeProject, decodeShellItem } from "./decode.ts";
import { applyThreadItems, BOUNDED_QUERY, deliveryOf, emptyFeed, HISTORY_QUERY, lastTurn, THREAD_FEED_OPTIONS } from "./feed.ts";
import { decodeModelCatalog, MODEL_CATALOG_REQUEST, type ModelChoice } from "./models.ts";
import { decodeSuggestion } from "./suggestion.ts";
import { decodeBoundedSnapshot, decodeHistoryPage, decodeThreadItem } from "./thread-decode.ts";
import type { ConnectionStatus, Delivery, HistoryPage, LastTurn, ProjectId, ProjectShell, ShellItem, Suggestion, T3Health, T3Problem, ThreadFeed, ThreadId } from "./types.ts";

/**
 * Where T3 is. A function is asked again before every connect, so a service on T3's machine
 * follows it to a new address (tailnet/origin.ts); one that throws says why there is none.
 */
export type OriginSource = string | (() => string);

export interface T3Options {
  origin: OriginSource;
  token: string;
  onShellItems?(items: ShellItem[]): void;
  onStatus(status: ConnectionStatus): void;
  /** T3 turned the token away (401 or 403) when asked for a socket ticket. The client keeps retrying. */
  onRefused?(): void;
  /** Why connecting failed, once per change of reason, and null once it connects again. */
  onProblem?(problem: T3Problem | null): void;
}

export interface T3Client {
  /** One request, one result. Rejects while offline and when the server answers with a failure. */
  request(tag: string, payload: unknown): Promise<unknown>;
  /**
   * A streaming request. `onItems` gets each chunk's values. The subscription is sent again,
   * with the same payload, after every reconnect. The returned function ends it.
   */
  subscribe(tag: string, payload: unknown, onItems: (values: unknown[]) => void): () => void;
  /** GET on the T3 HTTP API with this client's token. `ms`: give up after that long. */
  get(path: string, headers?: Record<string, string>, ms?: number): Promise<unknown>;
  /** One thread's live feed. `onFeed` gets the whole feed after every change. */
  subscribeThread(threadId: ThreadId, onFeed: (feed: ThreadFeed) => void): () => void;
  /**
   * The thread's latest prompt suggestion, now and on every change, or null. Check it against the
   * shell with `suggestionFor`. Always null while T3 Code's Labs setting is off.
   */
  subscribeSuggestion(threadId: ThreadId, onSuggestion: (suggestion: Suggestion | null) => void): () => void;
  /** The thread's feed from one bounded HTTP read, without a subscription. */
  readThread(threadId: ThreadId): Promise<ThreadFeed>;
  /**
   * One page of the thread's conversation before `cursor`, the opaque `older` of a feed or of the
   * page after it. Rejects when T3 does not answer within a few seconds.
   */
  readHistory(threadId: ThreadId, cursor: string): Promise<HistoryPage>;
  /** The thread's latest run, its request and its reply, from one bounded HTTP read. */
  readLastTurn(threadId: ThreadId): Promise<LastTurn | null>;
  /** Sends a command built in commands.ts. */
  run(request: T3Request): Promise<unknown>;
  /**
   * Sends a message and reports how the server took it: steered into the running turn, started a
   * turn, or queued behind one. `unknown` when the thread did not show the message in time.
   */
  sendMessage(input: SendMessageInput): Promise<{ messageId: string; delivery: Delivery | "unknown" }>;
  listProjects(): Promise<ProjectShell[]>;
  /** The models the server can run now, as T3 Code's model picker lists them. Rejects while offline. */
  listModels(): Promise<ModelChoice[]>;
  dispatch(payload: Record<string, unknown>): Promise<unknown>;
  /** T3's "No project" scratch project, created if the server has none. */
  ensureScratch(): Promise<ProjectId>;
  launchThread(payload: Record<string, unknown>): Promise<unknown>;
  /**
   * The page woke up. Reconnects now if the socket is down, or pings an open socket and replaces
   * it if nothing comes back within a few seconds.
   */
  wake(): void;
  /** Whether it holds T3 now, since when, and why not. */
  health(): T3Health;
  close(): void;
}

const PING_MS = 20_000;
/** An open socket that sends nothing back this long after a ping is dead. */
const PROBE_MS = 2000;
const BACKOFF_MS = [500, 1000, 2000, 4000, 8000, 15_000];
const DELIVERY_READS = 6;
const DELIVERY_GAP_MS = 400;
const MODELS_MS = 8000;
/** A history page is one read of a few hundred rows; one that takes longer than this is lost. */
const HISTORY_MS = 15_000;
const PROTOCOL = { "x-t3-orchestration-protocol": "2" };
const SHELL_PAYLOAD = { omitOlderSettled: true, omitIdleSubagents: true, requestCompletionMarker: true };

type Pending = { resolve(v: unknown): void; reject(e: Error): void };
type Subscription = { tag: string; payload: unknown; onItems(values: unknown[]): void; requestId: string | null };

/** The address an origin source gives now, without a trailing slash. Throws when it has none. */
export const originOf = (source: OriginSource): string => (typeof source === "string" ? source : source()).replace(/\/+$/, "");

export function connectT3(opts: T3Options): T3Client {
  let origin = "";
  let ws: WebSocket | null = null;
  let closed = false;
  let attempt = 0;
  let nextId = 1;
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let probeTimer: ReturnType<typeof setTimeout> | undefined;
  const pending = new Map<string, Pending>();
  const subscriptions = new Set<Subscription>();
  const streams = new Map<string, Subscription>();
  let status: ConnectionStatus = "connecting";
  /** When T3 was last found or lost. */
  let since = Date.now();
  let problem: T3Problem | null = null;

  const setStatus = (s: ConnectionStatus) => {
    if (s === status) return;
    if ((s === "live") !== (status === "live")) since = Date.now();
    status = s;
    opts.onStatus(s);
  };

  const setProblem = (p: T3Problem | null) => {
    if (p?.kind === problem?.kind && p?.detail === problem?.detail) return;
    problem = p;
    opts.onProblem?.(p);
  };

  const isOpen = () => ws !== null && ws.readyState === WebSocket.OPEN;
  const send = (frame: object) => ws?.send(JSON.stringify(frame));

  const failPending = (reason: string) => {
    for (const p of pending.values()) p.reject(new Error(reason));
    pending.clear();
  };

  function request(tag: string, payload: unknown): Promise<unknown> {
    if (!isOpen()) return Promise.reject(new Error("T3 is offline"));
    const id = String(nextId++);
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      send({ _tag: "Request", id, tag, payload, headers: [] });
    });
  }

  function start(sub: Subscription) {
    sub.requestId = String(nextId++);
    streams.set(sub.requestId, sub);
    send({ _tag: "Request", id: sub.requestId, tag: sub.tag, payload: sub.payload, headers: [] });
  }

  function subscribe(tag: string, payload: unknown, onItems: (values: unknown[]) => void): () => void {
    const sub: Subscription = { tag, payload, onItems, requestId: null };
    subscriptions.add(sub);
    if (isOpen()) start(sub);
    return () => {
      if (!subscriptions.delete(sub)) return;
      if (sub.requestId === null) return;
      streams.delete(sub.requestId);
      if (isOpen()) send({ _tag: "Interrupt", requestId: sub.requestId });
      sub.requestId = null;
    };
  }

  async function open(): Promise<void> {
    if (closed) return;
    setStatus("connecting");
    let socket: WebSocket;
    try {
      origin = originOf(opts.origin);
    } catch (e) {
      setProblem({ kind: "no-address", detail: e instanceof Error ? e.message : String(e) });
      return retry();
    }
    try {
      const res = await fetch(`${origin}/api/auth/websocket-ticket/rpc`, {
        method: "POST",
        headers: { authorization: `Bearer ${opts.token}` },
      });
      const refused = res.status === 401 || res.status === 403;
      if (refused && !closed) opts.onRefused?.();
      if (!res.ok) {
        setProblem({ kind: refused ? "refused" : "unreachable", detail: `${origin}: T3 answered ${res.status} to a socket ticket` });
        return retry();
      }
      const { ticket } = (await res.json()) as { ticket: string };
      const url = new URL(origin);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      url.pathname = "/ws";
      url.search = `orchestrationProtocol=2&wsTicket=${encodeURIComponent(ticket)}`;
      socket = new WebSocket(url.toString());
    } catch (e) {
      setProblem({ kind: "unreachable", detail: `${origin}: ${e instanceof Error ? e.message : String(e)}` });
      return retry();
    }
    if (closed) return socket.close();
    ws = socket;
    let opened = false;

    socket.onopen = () => {
      opened = true;
      attempt = 0;
      for (const sub of subscriptions) start(sub);
      pingTimer = setInterval(probe, PING_MS);
      setProblem(null);
      setStatus("live");
    };

    socket.onmessage = (ev) => {
      clearTimeout(probeTimer);
      probeTimer = undefined;
      let frames: unknown[];
      try {
        const parsed: unknown = JSON.parse(String(ev.data));
        frames = Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        return;
      }
      for (const f of frames) handleFrame(f as Record<string, unknown>);
    };

    socket.onclose = () => {
      if (!opened) setProblem({ kind: "unreachable", detail: `${origin}: the socket closed before it opened` });
      drop(socket);
    };
    socket.onerror = () => socket.close();
  }

  function drop(socket: WebSocket) {
    if (ws !== socket) return;
    ws = null;
    clearInterval(pingTimer);
    clearTimeout(probeTimer);
    probeTimer = undefined;
    streams.clear();
    for (const sub of subscriptions) sub.requestId = null;
    failPending("T3 connection closed");
    retry();
  }

  /** Pings, and drops the socket at once if nothing arrives in time. A dead socket may never close. */
  function probe() {
    const socket = ws;
    if (!socket || !isOpen() || probeTimer !== undefined) return;
    send({ _tag: "Ping" });
    probeTimer = setTimeout(() => {
      probeTimer = undefined;
      drop(socket);
      socket.close();
    }, PROBE_MS);
  }

  function handleFrame(f: Record<string, unknown>) {
    const requestId = typeof f.requestId === "string" ? f.requestId : String(f.requestId ?? "");
    if (f._tag === "Chunk") {
      const sub = streams.get(requestId);
      if (!sub) return;
      send({ _tag: "Ack", requestId });
      sub.onItems(Array.isArray(f.values) ? f.values : []);
    } else if (f._tag === "Exit") {
      const sub = streams.get(requestId);
      if (sub) {
        // The server ended the stream. It is sent again on the next reconnect.
        streams.delete(requestId);
        sub.requestId = null;
        return;
      }
      const p = pending.get(requestId);
      if (!p) return;
      pending.delete(requestId);
      const exit = (f.exit ?? {}) as { _tag?: string; value?: unknown; cause?: unknown };
      if (exit._tag === "Success") p.resolve(exit.value);
      else p.reject(new Error(`T3 request failed: ${JSON.stringify(exit.cause).slice(0, 300)}`));
    } else if (f._tag === "Defect") {
      failPending(`T3 defect: ${JSON.stringify(f.defect).slice(0, 300)}`);
    }
  }

  function retry() {
    if (closed) return;
    setStatus("offline");
    const delay = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)]!;
    attempt++;
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      void open();
    }, delay);
  }

  async function get(path: string, headers: Record<string, string> = {}, ms?: number): Promise<unknown> {
    const signal = ms === undefined ? undefined : AbortSignal.timeout(ms);
    const res = await fetch(`${originOf(opts.origin)}${path}`, { headers: { authorization: `Bearer ${opts.token}`, ...headers }, signal });
    if (!res.ok) throw new Error(`GET ${path.split("?")[0]} failed: ${res.status}`);
    return res.json();
  }

  const threadPath = (threadId: ThreadId) => `/api/orchestration/threads/${encodeURIComponent(threadId)}`;
  const readBounded = async (threadId: ThreadId) => decodeBoundedSnapshot(await get(`${threadPath(threadId)}/bounded?${BOUNDED_QUERY}`, PROTOCOL));

  if (opts.onShellItems) {
    const onShellItems = opts.onShellItems;
    subscribe("orchestration.subscribeShell", SHELL_PAYLOAD, (values) => {
      const items = values.flatMap((v) => decodeShellItem(v) ?? []);
      if (items.length) onShellItems(items);
    });
  }
  void open();

  return {
    request,
    subscribe,
    get,
    subscribeThread(threadId, onFeed) {
      let feed = emptyFeed(threadId);
      return subscribe("orchestration.subscribeThread", { threadId, ...THREAD_FEED_OPTIONS }, (values) => {
        const items = values.flatMap((v) => decodeThreadItem(v) ?? []);
        if (items.length === 0) return;
        feed = applyThreadItems(feed, items);
        onFeed(feed);
      });
    },
    subscribeSuggestion(threadId, onSuggestion) {
      return subscribe("orchestration.subscribePromptSuggestion", { threadId }, (values) => {
        if (values.length) onSuggestion(decodeSuggestion(values.at(-1)));
      });
    },
    async readThread(threadId) {
      const snapshot = await readBounded(threadId);
      return applyThreadItems(emptyFeed(threadId), snapshot ? [snapshot, { kind: "synchronized" }] : []);
    },
    async readHistory(threadId, cursor) {
      const page = decodeHistoryPage(await get(`${threadPath(threadId)}/history?cursor=${encodeURIComponent(cursor)}&${HISTORY_QUERY}`, PROTOCOL, HISTORY_MS));
      if (!page) throw new Error("T3 sent no history page");
      return page;
    },
    readLastTurn: async (threadId) => lastTurn(await readBounded(threadId)),
    run: (req) => request(req.tag, req.payload),
    async sendMessage(input) {
      const req = sendMessage(input);
      await request(req.tag, req.payload);
      for (let i = 0; i < DELIVERY_READS; i++) {
        const snapshot = await readBounded(input.threadId);
        const feed = applyThreadItems(emptyFeed(input.threadId), snapshot ? [snapshot] : []);
        const delivery = deliveryOf(feed, req.messageId);
        if (delivery) return { messageId: req.messageId, delivery };
        await new Promise((r) => setTimeout(r, DELIVERY_GAP_MS));
      }
      return { messageId: req.messageId, delivery: "unknown" };
    },
    async listProjects() {
      const body = (await get("/api/projects")) as { projects?: unknown };
      return Array.isArray(body.projects) ? body.projects.flatMap((p) => decodeProject(p) ?? []) : [];
    },
    listModels() {
      if (!isOpen()) return Promise.reject(new Error("T3 is offline"));
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          stop();
          reject(new Error("T3 sent no model list"));
        }, MODELS_MS);
        const stop = subscribe(MODEL_CATALOG_REQUEST.tag, MODEL_CATALOG_REQUEST.payload, (values) => {
          const catalog = values.map(decodeModelCatalog).find((c) => c !== null);
          if (!catalog) return;
          clearTimeout(timer);
          stop();
          resolve(catalog);
        });
      });
    },
    dispatch: (payload) => request("orchestration.dispatchCommand", payload),
    async ensureScratch() {
      const res = (await request("projects.ensureScratch", {})) as { projectId?: unknown } | null;
      if (typeof res?.projectId !== "string") throw new Error("T3 gave no scratch project id");
      return res.projectId;
    },
    launchThread: (payload) => request("orchestration.launchThread", payload),
    wake() {
      if (closed) return;
      if (retryTimer === undefined) return probe();
      clearTimeout(retryTimer);
      retryTimer = undefined;
      attempt = 0;
      void open();
    },
    health: () => ({ status, forMs: Date.now() - since, problem }),
    close() {
      closed = true;
      clearTimeout(retryTimer);
      clearTimeout(probeTimer);
      clearInterval(pingTimer);
      subscriptions.clear();
      streams.clear();
      failPending("T3 client closed");
      ws?.close();
    },
  };
}
