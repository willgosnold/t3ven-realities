import { afterEach, expect, test } from "bun:test";
import { connectT3, type T3Client } from "./client.ts";
import type { ConnectionStatus } from "./types.ts";

type Frame = Record<string, unknown>;

/** A socket server that records every client frame and lets the test answer. */
function server() {
  const received: Frame[] = [];
  const sockets = new Set<import("bun").ServerWebSocket<unknown>>();
  const srv = Bun.serve({
    port: 0,
    fetch(req, s) {
      const url = new URL(req.url);
      if (url.pathname === "/api/auth/websocket-ticket/rpc") return Response.json({ ticket: "t" });
      if (url.pathname === "/ws" && s.upgrade(req)) return undefined;
      return new Response("no", { status: 404 });
    },
    websocket: {
      open: (ws) => void sockets.add(ws),
      close: (ws) => void sockets.delete(ws),
      message(_ws, msg) {
        received.push(JSON.parse(String(msg)) as Frame);
      },
    },
  });
  const push = (frame: Frame) => sockets.forEach((ws) => ws.send(JSON.stringify(frame)));
  return {
    origin: `http://127.0.0.1:${srv.port}`,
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

function setup() {
  const s = server();
  const statuses: ConnectionStatus[] = [];
  const client: T3Client = connectT3({ origin: s.origin, token: "x", onStatus: (st) => statuses.push(st) });
  cleanup.push(() => client.close(), () => s.stop());
  return { s, client, statuses };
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
