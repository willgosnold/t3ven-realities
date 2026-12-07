// Watches the T3 shell and pushes finished, failed, asking and approval to an ntfy topic.
// Runs next to the T3 server. By default it only alerts on this checkout's demo threads;
// T3VEN_NOTIFY_ALL=1 lifts that fence for the operator's own deployment.
import { appendFileSync } from "node:fs";
import { compose, decodeSaid, initialWatch, step, type Alert } from "../notify/core.ts";
import { connectT3 } from "../src/t3/client.ts";
import { demoTag } from "./lib/tag.ts";

const origin = process.env.VITE_T3_ORIGIN?.replace(/\/+$/, "");
const token = process.env.VITE_T3_TOKEN;
const ntfy = (process.env.NTFY_URL ?? "http://127.0.0.1:8090").replace(/\/+$/, "");
const topic = process.env.NTFY_TOPIC;
const click = process.env.NTFY_CLICK;
const log = process.env.NOTIFY_LOG;
const only = process.env.T3VEN_NOTIFY_ALL === "1" ? "" : demoTag();
if (!origin || !token || !topic) throw new Error("Need VITE_T3_ORIGIN, VITE_T3_TOKEN and NTFY_TOPIC.");

async function said(threadId: string) {
  const res = await fetch(`${origin}/api/orchestration/threads/${encodeURIComponent(threadId)}/transcript`, {
    headers: { authorization: `Bearer ${token}`, "x-t3-orchestration-protocol": "2" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`transcript ${res.status}`);
  return decodeSaid(await res.json());
}

async function deliver(alert: Alert) {
  const push = compose(alert, await said(alert.threadId).catch(() => ({ reply: null, question: null })));
  const body = { topic, ...push, ...(click ? { click } : {}) };
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (process.env.NTFY_TOKEN) headers.authorization = `Bearer ${process.env.NTFY_TOKEN}`;
  const res = await fetch(ntfy, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
  const line = JSON.stringify({ at: new Date().toISOString(), to: `${ntfy}/${topic}`, status: res.status, alert, body });
  console.log(line);
  if (log) appendFileSync(log, line + "\n");
}

let watch = initialWatch();
connectT3({
  origin,
  token,
  onStatus: (s) => console.error(`t3: ${s}`),
  onShellItems(items) {
    const r = step(watch, items, only);
    watch = r.watch;
    for (const alert of r.alerts) deliver(alert).catch((e) => console.error(`push failed: ${e}`));
  },
});
console.error(`notify: watching ${only ? `threads titled "${only}..."` : "all threads"}, pushing to ${ntfy}/${topic}`);
