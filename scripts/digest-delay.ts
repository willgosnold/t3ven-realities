#!/usr/bin/env bun
// The digest's delay after a turn ends, through the running service on live demo threads: follows
// the service's stream and T3's shell, and prints, per digest, how long after the run ended it
// came. Start the service fenced to the demo tag first, then run demo turns (digest-collect.ts).
//
//   bun digest/main.ts --port 8894 &
//   bun scripts/digest-delay.ts http://127.0.0.1:8894 [minutes] > delays.json
import { parseSse } from "../src/digest/client.ts";
import { decodeDigest } from "../src/digest/digest.ts";
import { connectLive } from "./lib/live.ts";

const url = process.argv[2];
const minutes = Number(process.argv[3] ?? 20);
if (!url) throw new Error("usage: digest-delay.ts <service url> [minutes]");
const live = await connectLive();
const rows: { threadId: string; source: string; ms: number }[] = [];
const res = await fetch(`${url}/v1/events`, { headers: { authorization: `Bearer ${process.env.VITE_T3_TOKEN}` } });
if (!res.ok || !res.body) throw new Error(`the service answered ${res.status}`);
const started = Date.now();
const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
let buffer = "";
setTimeout(() => void reader.cancel(), minutes * 60_000);
for (;;) {
  const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }));
  if (done) break;
  const parsed = parseSse(buffer + value);
  buffer = parsed.rest;
  for (const ev of parsed.events) {
    const d = ev.event === "digest" ? decodeDigest(JSON.parse(ev.data)) : null;
    const t = d && live.shell.get(d.threadId);
    if (!d || !t?.latestRunCompletedAt || t.latestRunId !== d.runId) continue;
    const ended = Date.parse(t.latestRunCompletedAt);
    if (ended < started) continue; // made at start for a card already on the deck
    rows.push({ threadId: d.threadId, source: d.source, ms: Date.now() - ended });
    console.error(`${d.source} ${Date.now() - ended} ms`);
  }
}
const ms = rows.filter((r) => r.source === "model").map((r) => r.ms).sort((a, b) => a - b);
console.log(JSON.stringify({ digests: rows.length, model: ms.length, median: ms[Math.floor((ms.length - 1) / 2)], worst: ms.at(-1), rows }, null, 1));
live.close();
process.exit(0);
