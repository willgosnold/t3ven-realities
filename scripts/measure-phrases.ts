#!/usr/bin/env bun
// Does the operator repeat short messages, and what would reading them from T3 cost? Read-only,
// against the server in .env.local. Prints counts and sizes only, never a message or a title.
//
//   bun scripts/measure-phrases.ts [--runs 3]
//
// Phrases: every typed message in the full transcript of every thread that is not a demo thread
// (active, older settled and archived), judged by the app's own rules in src/hud/phrases.ts.
// Cost: what a daily read of the 30 newest threads' bounded windows takes, as the app would make
// it: requests, the JSON the app would parse, the gzip bytes on the wire, and seconds.
import { learned, NO_PHRASES, phraseKey, remember, type Sent } from "../src/hud/phrases.ts";
import { BOUNDED_QUERY } from "../src/t3/feed.ts";
import { toAscii } from "../src/t3/thread-decode.ts";
import { withoutHudSuffix } from "../src/t3/old-hud.ts";
import { connectLive } from "./lib/live.ts";

const args = process.argv.slice(2);
const runs = Number(args[args.indexOf("--runs") + 1] || 3);
const DAILY_THREADS = 30;
const origin = process.env.VITE_T3_ORIGIN!.replace(/\/+$/, "");
const headers = { authorization: `Bearer ${process.env.VITE_T3_TOKEN}`, "x-t3-orchestration-protocol": "2" };

type Row = { id: string; title: string; updatedAt: string; parentThreadId?: string | null };
type Item = { id?: string; type?: string; createdBy?: string; creationSource?: string; text?: string; startedAt?: string };

const live = await connectLive();
await new Promise((r) => setTimeout(r, 3000));
const older = (await live.client.request("orchestration.getOlderSettledThreads", { before: { settledAt: new Date().toISOString() }, limit: 50 })) as { threads?: Row[] };
const archived = (await live.client.request("orchestration.getArchivedShellSnapshot", {})) as { threads?: Row[] };
const threads = [...(live.shell.values() as Iterable<Row>), ...(older.threads ?? []), ...(archived.threads ?? [])].filter((t) => !t.title.startsWith("t3ven demo"));

// Phrases, from whole transcripts.
const sent: Sent[] = [];
let words4 = 0;
for (const t of threads) {
  const body = (await live.client.get(`/api/orchestration/threads/${encodeURIComponent(t.id)}/transcript`, headers)) as { items?: { item?: Item }[] };
  for (const { item } of body.items ?? []) {
    if (item?.type !== "user_message" || item.createdBy !== "user" || !["web", "mobile"].includes(item.creationSource ?? "")) continue;
    const text = toAscii(withoutHudSuffix(item.text ?? "")).replace(/\s+/g, " ").trim();
    if (text.split(" ").length <= 4) words4++;
    sent.push({ id: item.id ?? "", threadId: t.id, text, situation: "finished", at: item.startedAt ?? "" });
  }
}
const book = remember(NO_PHRASES, sent);
const keys = new Map<string, number>();
for (const s of book.sent) keys.set(phraseKey(s.text), (keys.get(phraseKey(s.text)) ?? 0) + 1);

// Cost of a daily read.
const newest = [...live.shell.values()].filter((t) => !t.parentThreadId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, DAILY_THREADS);
const bounded = (id: string) => `${origin}/api/orchestration/threads/${encodeURIComponent(id)}/bounded?${BOUNDED_QUERY}`;
const seconds: number[] = [];
let json = 0;
for (let i = 0; i < runs; i++) {
  const t0 = performance.now();
  json = 0;
  for (const t of newest) json += (await (await fetch(bounded(t.id), { headers })).text()).length;
  seconds.push((performance.now() - t0) / 1000);
}
let wire = 0;
for (const t of newest) wire += (await (await fetch(bounded(t.id), { headers: { ...headers, "accept-encoding": "gzip" }, decompress: false } as RequestInit)).arrayBuffer()).byteLength;
seconds.sort((a, b) => a - b);

console.log({
  phrases: {
    threads: threads.length,
    typed: sent.length,
    fourWordsOrFewer: words4,
    shortAndPlain: book.sent.length,
    distinct: keys.size,
    repeated: [...keys.values()].filter((c) => c >= 2).length,
    inTwoOrMoreThreads: learned(book).length,
    sendsOfEach: learned(book).map((p) => p.count),
  },
  dailyReadCost: { requests: newest.length, jsonBytes: json, wireBytes: wire, seconds: { runs, min: seconds[0]!.toFixed(2), max: seconds.at(-1)!.toFixed(2) } },
});
live.close();
process.exit(0);
