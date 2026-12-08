import { afterEach, expect, test } from "bun:test";
import { connectT3, type T3Client } from "./client.ts";
import type { ConnectionStatus } from "./types.ts";

type Frame = Record<string, unknown>;

/**
 * A socket server that records every client frame and lets the test answer. `ticket` is the
 * status the ticket endpoint answers with, and `pong` whether it answers pings, as T3 does.
 */
function server(opts: { ticket?: number; pong?: boolean } = {}) {
  const received: Frame[] = [];
  const sockets = new Set<import("bun").ServerWebSocket<unknown>>();
  const srv = Bun.serve({
    port: 0,
    fetch(req, s) {
      const url = new URL(req.url);
      if (url.pathname === "/api/auth/websocket-ticket/rpc") {
        const status = opts.ticket ?? 200;
        return status === 200 ? Response.json({ ticket: "t" }) : new Response("no", { status });
      }
      if (url.pathname === "/ws" && s.upgrade(req)) return undefined;
      return new Response("no", { status: 404 });
    },
    websocket: {
      open: (ws) => void sockets.add(ws),
      close: (ws) => void sockets.delete(ws),
      message(ws, msg) {
        const frame = JSON.parse(String(msg)) as Frame;
        received.push(frame);
        if (frame._tag === "Ping" && opts.pong) ws.send(JSON.stringify({ _tag: "Pong" }));
      },
    },
  });
  const push = (frame: Frame) => sockets.forEach((ws) => ws.send(JSON.stringify(frame)));
  return {
    origin: `http://127.0.0.1:${srv.port}`,
    tickets: (status: number) => void (opts.ticket = status),
    pings: () => received.filter((f) => f._tag === "Ping").length,
    received,
    push,
    dropAll: () => sockets.forEach((ws) => ws.close()),
    requests: (tag: string) => received.filter((f) => f._tag === "Request" && f.tag === tag),
    stop: () => srv.stop(true),
  };
}

const until = async (check: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out");
    await Bun.sleep(5);
  }
};

let cleanup: (() => void)[] = [];
afterEach(() => {
  cleanup.forEach((f) => f());
  cleanup = [];
});

function setup(opts: Parameters<typeof server>[0] = {}) {
  const s = server(opts);
  const statuses: ConnectionStatus[] = [];
  let refused = 0;
  const client: T3Client = connectT3({ origin: s.origin, token: "x", onStatus: (st) => statuses.push(st), onRefused: () => refused++ });
  cleanup.push(() => client.close(), () => s.stop());
  return { s, client, statuses, refused: () => refused };
}

test("request resolves with the Exit value and rejects on failure", async () => {
  const { s, client, statuses } = setup();
  await until(() => statuses.includes("live"));
  const ok = client.request("orchestration.dispatchCommand", { type: "x" });
  await until(() => s.requests("orchestration.dispatchCommand").length === 1);
  const id = s.requests("orchestration.dispatchCommand")[0]!.id;
  s.push({ _tag: "Exit", requestId: id, exit: { _tag: "Success", value: { sequence: 7 } } });
  expect(await ok).toEqual({ sequence: 7 });

  const bad = client.request("orchestration.dispatchCommand", { type: "y" });
  await until(() => s.requests("orchestration.dispatchCommand").length === 2);
  const id2 = s.requests("orchestration.dispatchCommand")[1]!.id;
  s.push({ _tag: "Exit", requestId: id2, exit: { _tag: "Failure", cause: [] } });
  await expect(bad).rejects.toThrow("T3 request failed");
});

test("subscribe delivers chunk values, acks each chunk, and interrupts on unsubscribe", async () => {
  const { s, client } = setup();
  const got: unknown[] = [];
  const stop = client.subscribe("orchestration.subscribeThread", { threadId: "a" }, (v) => got.push(...v));
  await until(() => s.requests("orchestration.subscribeThread").length === 1);
  const id = s.requests("orchestration.subscribeThread")[0]!.id;
  expect(s.requests("orchestration.subscribeThread")[0]!.payload).toEqual({ threadId: "a" });
  s.push({ _tag: "Chunk", requestId: id, values: [{ kind: "synchronized" }, { kind: "x" }] });
  await until(() => got.length === 2);
  await until(() => s.received.some((f) => f._tag === "Ack" && f.requestId === id));
  stop();
  await until(() => s.received.some((f) => f._tag === "Interrupt" && f.requestId === id));
  s.push({ _tag: "Chunk", requestId: id, values: [{ kind: "late" }] });
  await Bun.sleep(30);
  expect(got).toEqual([{ kind: "synchronized" }, { kind: "x" }]);
});

test("subscriptions are sent again after a reconnect, ended ones are not", async () => {
  const { s, client, statuses } = setup();
  client.subscribe("orchestration.subscribeThread", { threadId: "kept" }, () => {});
  const stop = client.subscribe("orchestration.subscribeThread", { threadId: "ended" }, () => {});
  await until(() => s.requests("orchestration.subscribeThread").length === 2);
  stop();
  s.dropAll();
  await until(() => statuses.filter((x) => x === "live").length === 2, 5000);
  await until(() => s.requests("orchestration.subscribeThread").length === 3);
  const last = s.requests("orchestration.subscribeThread")[2]!;
  expect(last.payload).toEqual({ threadId: "kept" });
});

test("the shell subscription is a subscription like any other", async () => {
  const s = server();
  const got: string[] = [];
  const client = connectT3({
    origin: s.origin,
    token: "x",
    onStatus() {},
    onShellItems: (items) => got.push(...items.map((i) => i.kind)),
  });
  cleanup.push(() => client.close(), () => s.stop());
  await until(() => s.requests("orchestration.subscribeShell").length === 1);
  const req = s.requests("orchestration.subscribeShell")[0]!;
  expect(req.payload).toMatchObject({ requestCompletionMarker: true });
  s.push({ _tag: "Chunk", requestId: req.id, values: [{ kind: "synchronized" }, { kind: "unknown-kind" }] });
  await until(() => got.length === 1);
  expect(got).toEqual(["synchronized"]);
});

test("a refused token is reported, and the client keeps trying with it", async () => {
  const { s, statuses, refused } = setup({ ticket: 401 });
  await until(() => refused() === 1);
  expect(statuses).toEqual(["offline"]);
  s.tickets(200);
  await until(() => statuses.includes("live"), 3000);
});

test("a server error on the ticket is not a refusal", async () => {
  const { statuses, refused } = setup({ ticket: 500 });
  await until(() => statuses.includes("offline"));
  await Bun.sleep(700);
  expect(refused()).toBe(0);
});

test("waking while offline reconnects at once instead of waiting out the backoff", async () => {
  const { s, client, statuses } = setup({ ticket: 500 });
  await until(() => s.received.length === 0 && statuses.includes("offline"));
  await Bun.sleep(600);
  s.tickets(200);
  const woke = Date.now();
  client.wake();
  await until(() => statuses.includes("live"), 3000);
  expect(Date.now() - woke).toBeLessThan(400);
});

test("waking replaces an open socket that no longer answers, and keeps one that does", async () => {
  const silent = setup();
  const answering = setup({ pong: true });
  await until(() => silent.statuses.includes("live") && answering.statuses.includes("live"));
  silent.client.wake();
  answering.client.wake();
  await until(() => silent.statuses.filter((x) => x === "live").length === 2, 5000);
  expect(silent.statuses).toEqual(["live", "offline", "connecting", "live"]);
  expect(answering.statuses).toEqual(["live"]);
  expect(answering.s.pings()).toBe(1);
}, 10_000);

test("a thread's prompt suggestion arrives decoded, and null when the server has none", async () => {
  const { s, client } = setup();
  const got: unknown[] = [];
  client.subscribeSuggestion("a", (v) => got.push(v));
  await until(() => s.requests("orchestration.subscribePromptSuggestion").length === 1);
  const req = s.requests("orchestration.subscribePromptSuggestion")[0]!;
  expect(req.payload).toEqual({ threadId: "a" });
  s.push({ _tag: "Chunk", requestId: req.id, values: [null] });
  s.push({ _tag: "Chunk", requestId: req.id, values: [{ runId: "r1", text: " commit this \n" }] });
  s.push({ _tag: "Chunk", requestId: req.id, values: [{ runId: "r2" }] });
  await until(() => got.length === 3);
  expect(got).toEqual([null, { runId: "r1", text: "commit this" }, null]);
});
