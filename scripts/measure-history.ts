#!/usr/bin/env bun
// Measures what reading back through a thread costs on a live T3, with the app's own decoder and
// entry rule: the bounded window's messages, each older page's size and messages, how many pages
// reach the first message, and how many assistant messages a turn carries. Read-only. Prints ids
// and counts only, never thread content.
//
//   bun scripts/measure-history.ts [threadId...]     # default: the 6 threads with the most items
import { entries } from "../src/t3/conversation.ts";
import { BOUNDED_QUERY, HISTORY_QUERY } from "../src/t3/feed.ts";
import { decodeBoundedSnapshot, decodeHistoryPage } from "../src/t3/thread-decode.ts";
import type { Said } from "../src/t3/types.ts";

const origin = process.env.VITE_T3_ORIGIN!.replace(/\/+$/, "");
const headers = { authorization: `Bearer ${process.env.VITE_T3_TOKEN!}`, "x-t3-orchestration-protocol": "2" };
const MAX_PAGES = 40;

async function busiest(n: number): Promise<string[]> {
  const res = await fetch(`${origin}/api/auth/websocket-ticket/rpc`, { method: "POST", headers });
  const { ticket } = (await res.json()) as { ticket: string };
  const url = new URL(origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/ws";
  url.search = `orchestrationProtocol=2&wsTicket=${encodeURIComponent(ticket)}`;
  const ws = new WebSocket(url.toString());
  const rows: { id: string; items: number }[] = [];
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 30_000);
    ws.onopen = () => ws.send(JSON.stringify({ _tag: "Request", id: "1", tag: "orchestration.subscribeShell", payload: { requestCompletionMarker: true, omitOlderSettled: true, omitIdleSubagents: true }, headers: [] }));
    ws.onmessage = (ev) => {
      const parsed = JSON.parse(String(ev.data));
      for (const f of Array.isArray(parsed) ? parsed : [parsed]) {
        if (f._tag !== "Chunk") continue;
        ws.send(JSON.stringify({ _tag: "Ack", requestId: f.requestId }));
        for (const v of f.values) {
          for (const t of v.snapshot?.threads ?? []) rows.push({ id: t.id, items: t.itemCount ?? 0 });
          if (v.kind === "synchronized") resolve();
        }
      }
    };
  });
  ws.close();
  return rows.sort((a, b) => b.items - a.items).slice(0, n).map((r) => r.id);
}

/** The body, its size as sent plain and gzipped, and how long it took. */
async function read(path: string): Promise<{ body: unknown; plain: number; gzip: number; ms: number }> {
  const t0 = performance.now();
  const res = await fetch(`${origin}${path}`, { headers });
  if (!res.ok) throw new Error(`${path.split("?")[0]}: ${res.status}`);
  const text = await res.text();
  const ms = performance.now() - t0;
  return { body: JSON.parse(text), plain: Buffer.byteLength(text), gzip: Bun.gzipSync(Buffer.from(text)).byteLength, ms };
}

const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`;
const runsOf = (said: Said[]) => {
  const per = new Map<string, number>();
  for (const s of said) if (s.by === "agent" && s.runId) per.set(s.runId, (per.get(s.runId) ?? 0) + 1);
  return [...per.values()];
};

const ids = process.argv.length > 2 ? process.argv.slice(2) : await busiest(6);
const perRun: number[] = [];
let emptyLast = 0;
let runs = 0;
let outOfOrder = 0;
for (const id of ids) {
  const path = `/api/orchestration/threads/${encodeURIComponent(id)}`;
  const bounded = await read(`${path}/bounded?${BOUNDED_QUERY}`);
  const snap = decodeBoundedSnapshot(bounded.body);
  if (snap?.kind !== "snapshot") continue;
  let said = snap.said;
  const window = entries(said, null).length;
  let cursor = snap.older;
  const pages: string[] = [];
  while (cursor && pages.length < MAX_PAGES) {
    const r = await read(`${path}/history?cursor=${encodeURIComponent(cursor)}&${HISTORY_QUERY}`);
    const page = decodeHistoryPage(r.body)!;
    pages.push(`${page.said.length} msgs/${entries(page.said, null).length} entries ${kb(r.plain)} (${kb(r.gzip)} gz) ${r.ms.toFixed(0)} ms`);
    said = [...page.said, ...said];
    cursor = page.older;
  }
  const times = said.map((s) => s.at).filter(Boolean);
  outOfOrder += times.filter((t, i) => i > 0 && t < times[i - 1]!).length;
  const counts = runsOf(said);
  perRun.push(...counts);
  runs += counts.length;
  const byRun = new Map<string, Said[]>();
  for (const s of said) if (s.by === "agent" && s.runId) byRun.set(s.runId, [...(byRun.get(s.runId) ?? []), s]);
  for (const list of byRun.values()) if (!list.at(-1)!.text.trim()) emptyLast++;
  console.log(`${id.slice(0, 12)}  window ${snap.said.length} msgs/${window} entries (${kb(bounded.plain)}, ${kb(bounded.gzip)} gz)  ${pages.length} pages${cursor ? "+" : " to the first message"}  all ${entries(said, null).length} entries`);
  for (const p of pages.slice(0, 3)) console.log(`    ${p}`);
}
perRun.sort((a, b) => a - b);
const at = (q: number) => perRun[Math.min(perRun.length - 1, Math.floor(q * perRun.length))];
console.log(`\nassistant messages per turn over ${runs} turns: median ${at(0.5)}, p90 ${at(0.9)}, max ${perRun.at(-1)}; turns of one message ${perRun.filter((n) => n === 1).length}`);
console.log(`turns whose last assistant message is empty: ${emptyLast}; messages out of time order: ${outOfOrder}`);
