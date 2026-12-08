#!/usr/bin/env bun
// Measures what one thread read costs, before (whole transcript, plain subscribe) and after
// (bounded read, bounded subscribe). Read-only. With no thread id it picks the active thread
// with the most items. Prints ids and sizes only, never thread content.
//
//   bun scripts/measure-feed.ts [threadId]
//
// HTTP: bytes curl would download, with and without `accept-encoding: gzip`.
// Socket: the JSON text of every frame until the `synchronized` item, and that text deflated,
// which is close to what permessage-deflate (negotiated by this server) puts on the wire.
import { deflateRawSync } from "node:zlib";
import { BOUNDED_QUERY, THREAD_FEED_OPTIONS } from "../src/t3/feed.ts";
import { withTimeout } from "./lib/live.ts";

const origin = process.env.VITE_T3_ORIGIN!.replace(/\/+$/, "");
const token = process.env.VITE_T3_TOKEN!;

async function pickThread(): Promise<string> {
  const shell = await raw("orchestration.subscribeShell", { requestCompletionMarker: true, omitOlderSettled: true, omitIdleSubagents: true });
  let best = { id: "", items: -1 };
  for (const v of shell.values) {
    const threads = (v as { snapshot?: { threads?: { id: string; itemCount?: number }[] } }).snapshot?.threads ?? [];
    for (const t of threads) if ((t.itemCount ?? 0) > best.items) best = { id: t.id, items: t.itemCount ?? 0 };
  }
  console.log(`thread ${best.id} (${best.items} items)`);
  return best.id;
}

async function http(path: string, gzip: boolean): Promise<number> {
  const res = await fetch(`${origin}${path}`, {
    headers: { authorization: `Bearer ${token}`, "x-t3-orchestration-protocol": "2", "accept-encoding": gzip ? "gzip" : "identity" },
    decompress: false,
  } as RequestInit);
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return (await res.arrayBuffer()).byteLength;
}

/** Opens a socket, sends one request, and collects frames until `synchronized` or the Exit. */
async function raw(tag: string, payload: object): Promise<{ text: number; deflated: number; values: unknown[] }> {
  const res = await fetch(`${origin}/api/auth/websocket-ticket/rpc`, { method: "POST", headers: { authorization: `Bearer ${token}` } });
  const { ticket } = (await res.json()) as { ticket: string };
  const url = new URL(origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/ws";
  url.search = `orchestrationProtocol=2&wsTicket=${encodeURIComponent(ticket)}`;
  const ws = new WebSocket(url.toString());
  let text = 0;
  let deflated = 0;
  const values: unknown[] = [];
  await withTimeout(
    new Promise<void>((resolve) => {
      ws.onopen = () => ws.send(JSON.stringify({ _tag: "Request", id: "1", tag, payload, headers: [] }));
      ws.onmessage = (ev) => {
        const s = String(ev.data);
        text += Buffer.byteLength(s);
        deflated += deflateRawSync(s).byteLength;
        const parsed: unknown = JSON.parse(s);
        for (const f of (Array.isArray(parsed) ? parsed : [parsed]) as Record<string, unknown>[]) {
          if (f._tag === "Exit") resolve();
          if (f._tag !== "Chunk") continue;
          ws.send(JSON.stringify({ _tag: "Ack", requestId: f.requestId }));
          for (const v of f.values as Record<string, unknown>[]) {
            values.push(v);
            if (v.kind === "synchronized") resolve();
          }
        }
      };
    }),
    60_000,
    tag,
  );
  ws.close();
  return { text, deflated, values };
}

const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;
const threadId = process.argv[2] ?? (await pickThread());
const path = `/api/orchestration/threads/${encodeURIComponent(threadId)}`;
const rows: [string, number, number][] = [];
rows.push(["before: GET /transcript (one reply read)", await http(`${path}/transcript`, false), await http(`${path}/transcript`, true)]);
rows.push(["after:  GET /bounded?<feed flags> (one reply read)", await http(`${path}/bounded?${BOUNDED_QUERY}`, false), await http(`${path}/bounded?${BOUNDED_QUERY}`, true)]);
const plain = await raw("orchestration.subscribeThread", { threadId, requestCompletionMarker: true });
rows.push(["before: subscribeThread, no options", plain.text, plain.deflated]);
const bounded = await raw("orchestration.subscribeThread", { threadId, ...THREAD_FEED_OPTIONS });
rows.push(["after:  subscribeThread, feed options", bounded.text, bounded.deflated]);

console.log(`${"read".padEnd(50)} ${"plain".padStart(10)} ${"compressed".padStart(11)}`);
for (const [name, a, b] of rows) console.log(`${name.padEnd(50)} ${kb(a).padStart(10)} ${kb(b).padStart(11)}`);
process.exit(0);
