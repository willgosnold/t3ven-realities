// The only module that touches fetch/WebSocket. Runs in the browser and under bun.
import { decodeLatestReply, decodeShellItem } from "./decode.ts";
import type { ConnectionStatus, Reply, ShellItem, ThreadId } from "./types.ts";

export interface T3Options {
  origin: string;
  token: string;
  onShellItems(items: ShellItem[]): void;
  onStatus(status: ConnectionStatus): void;
}

export interface T3Client {
  dispatch(payload: Record<string, unknown>): Promise<unknown>;
  launchThread(payload: Record<string, unknown>): Promise<unknown>;
  latestReply(threadId: ThreadId): Promise<Reply | null>;
  close(): void;
}

const PING_MS = 20_000;
const BACKOFF_MS = [500, 1000, 2000, 4000, 8000, 15_000];

type Pending = { resolve(v: unknown): void; reject(e: Error): void };

export function connectT3(opts: T3Options): T3Client {
  const origin = opts.origin.replace(/\/+$/, "");
  let ws: WebSocket | null = null;
  let closed = false;
  let attempt = 0;
  let nextId = 1;
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  const pending = new Map<string, Pending>();
  let status: ConnectionStatus = "connecting";

  const setStatus = (s: ConnectionStatus) => {
    if (s === status) return;
    status = s;
    opts.onStatus(s);
  };

  const send = (frame: object) => ws?.send(JSON.stringify(frame));

  const failPending = (reason: string) => {
    for (const p of pending.values()) p.reject(new Error(reason));
    pending.clear();
  };

  function request(tag: string, payload: unknown): Promise<unknown> {
    if (!ws || ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error("T3 is offline"));
    const id = String(nextId++);
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      send({ _tag: "Request", id, tag, payload, headers: [] });
    });
  }

  async function open(): Promise<void> {
    if (closed) return;
    setStatus("connecting");
    let socket: WebSocket;
    try {
      const res = await fetch(`${origin}/api/auth/websocket-ticket/rpc`, {
        method: "POST",
        headers: { authorization: `Bearer ${opts.token}` },
      });
      if (!res.ok) throw new Error(`ticket request failed: ${res.status}`);
      const { ticket } = (await res.json()) as { ticket: string };
      const url = new URL(origin);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      url.pathname = "/ws";
      url.search = `orchestrationProtocol=2&wsTicket=${encodeURIComponent(ticket)}`;
      socket = new WebSocket(url.toString());
    } catch {
      return retry();
    }
    if (closed) return socket.close();
    ws = socket;
    let subscribeId = "";

    socket.onopen = () => {
      attempt = 0;
      subscribeId = String(nextId++);
      send({
        _tag: "Request",
        id: subscribeId,
        tag: "orchestration.subscribeShell",
        payload: { omitOlderSettled: true, omitIdleSubagents: true, requestCompletionMarker: true },
        headers: [],
      });
      pingTimer = setInterval(() => send({ _tag: "Ping" }), PING_MS);
      setStatus("live");
    };

    socket.onmessage = (ev) => {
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
      if (ws !== socket) return;
      ws = null;
      clearInterval(pingTimer);
      failPending("T3 connection closed");
      if (!closed) {
        setStatus("offline");
        retry();
      }
    };
    socket.onerror = () => socket.close();
  }

  function handleFrame(f: Record<string, unknown>) {
    const requestId = typeof f.requestId === "string" ? f.requestId : "";
    if (f._tag === "Chunk") {
      send({ _tag: "Ack", requestId });
      const values = Array.isArray(f.values) ? f.values : [];
      const items = values.flatMap((v) => decodeShellItem(v) ?? []);
      if (items.length) opts.onShellItems(items);
    } else if (f._tag === "Exit") {
      const p = pending.get(requestId);
      if (!p) return;
      pending.delete(requestId);
      const exit = (f.exit ?? {}) as { _tag?: string; value?: unknown; cause?: unknown };
      if (exit._tag === "Success") p.resolve(exit.value);
      else p.reject(new Error(`T3 request failed: ${JSON.stringify(exit.cause).slice(0, 300)}`));
    }
  }

  function retry() {
    if (closed) return;
    setStatus("offline");
    const delay = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)]!;
    attempt++;
    retryTimer = setTimeout(() => void open(), delay);
  }

  void open();

  return {
    dispatch: (payload) => request("orchestration.dispatchCommand", payload),
    launchThread: (payload) => request("orchestration.launchThread", payload),
    async latestReply(threadId) {
      const res = await fetch(`${origin}/api/orchestration/threads/${encodeURIComponent(threadId)}/transcript`, {
        headers: { authorization: `Bearer ${opts.token}`, "x-t3-orchestration-protocol": "2" },
      });
      if (!res.ok) throw new Error(`transcript request failed: ${res.status}`);
      return decodeLatestReply(await res.json());
    },
    close() {
      closed = true;
      clearTimeout(retryTimer);
      clearInterval(pingTimer);
      failPending("T3 client closed");
      ws?.close();
    },
  };
}
