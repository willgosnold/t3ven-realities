// Watches the T3 shell and reports finished, failed, asking and approval two ways:
// - Even Hub notify: the Even app on the phone polls POST /even/notify (serve it over HTTPS,
//   for example with `tailscale serve`), and the glasses show the card under this app's name.
// - ntfy, when NTFY_TOPIC is set: an Android notification that the Even app can mirror.
// By default it only alerts on this checkout's demo threads; T3VEN_NOTIFY_ALL=1 lifts that fence.
// On bob it runs as a user service: scripts/services.sh install.
import { appendFileSync } from "node:fs";
import { compose, emptyOutbox, enqueue, initialWatch, poll, said, step, still, widget, type Alert, type Push } from "../notify/core.ts";
import { connectT3 } from "../src/t3/client.ts";
import { demoTag } from "./lib/tag.ts";
import { caller, funnelRefused } from "../tailnet/trust.ts";

const origin = process.env.VITE_T3_ORIGIN?.replace(/\/+$/, "");
const token = process.env.VITE_T3_TOKEN;
const port = Number(process.env.NOTIFY_PORT ?? 8791);
const ntfy = (process.env.NTFY_URL ?? "http://127.0.0.1:8090").replace(/\/+$/, "");
const topic = process.env.NTFY_TOPIC;
const click = process.env.NTFY_CLICK;
const logFile = process.env.NOTIFY_LOG;
const only = process.env.T3VEN_NOTIFY_ALL === "1" ? "" : demoTag();
if (!origin || !token) throw new Error("Need VITE_T3_ORIGIN and VITE_T3_TOKEN.");

function log(entry: object) {
  const line = JSON.stringify({ at: new Date().toISOString(), ...entry });
  console.log(line);
  if (logFile) appendFileSync(logFile, line + "\n");
}

async function sendNtfy(push: Push) {
  const body = { topic, ...push, ...(click ? { click } : {}) };
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (process.env.NTFY_TOKEN) headers.authorization = `Bearer ${process.env.NTFY_TOKEN}`;
  const res = await fetch(ntfy, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
  log({ route: "ntfy", to: `${ntfy}/${topic}`, status: res.status, body });
}

let outbox = emptyOutbox();

async function deliver(alert: Alert) {
  const feed = await client.readThread(alert.threadId).catch(() => null);
  const push = compose(alert, feed ? said(feed) : { reply: null, question: null });
  outbox = enqueue(outbox, alert, push);
  log({ route: "even-outbox", alert, push });
  if (topic) await sendNtfy(push);
}

const noStore = { "cache-control": "no-store" };

Bun.serve({
  hostname: "127.0.0.1",
  port,
  async fetch(req) {
    // Open to the tailnet, as the Even app polls it with no secret. Never to Funnel.
    if (caller(req.headers, null).kind === "funnel") return funnelRefused();
    const url = new URL(req.url);
    // Tailscale Serve mounts this at /even and may or may not strip the prefix, so match the end.
    if (req.method === "GET" && url.pathname.endsWith("/widget")) {
      outbox = still(outbox, watch, Date.now());
      return Response.json({ status: widget(outbox) }, { headers: noStore });
    }
    if (req.method !== "POST" || !url.pathname.endsWith("/notify")) return new Response("not found", { status: 404 });
    const body = (await req.json().catch(() => ({}))) as { receivedIds?: unknown };
    const receivedIds = Array.isArray(body.receivedIds) ? body.receivedIds.filter((x): x is string => typeof x === "string") : [];
    const r = poll(still(outbox, watch, Date.now()), receivedIds);
    outbox = r.outbox;
    log({ route: "even-poll", recipient: req.headers.get("x-evenhub-recipient-id"), receivedIds, reply: r.reply });
    return Response.json(r.reply, { headers: noStore });
  },
});

let watch = initialWatch();
const client = connectT3({
  origin,
  token,
  onStatus: (s) => console.error(`t3: ${s}`),
  onShellItems(items) {
    const r = step(watch, items, only);
    watch = r.watch;
    for (const alert of r.alerts) deliver(alert).catch((e) => console.error(`deliver failed: ${e}`));
  },
});
console.error(
  `notify: watching ${only ? `threads titled "${only}..."` : "all threads"}; Even poll at http://127.0.0.1:${port}/even/notify` +
    (topic ? `; ntfy ${ntfy}/${topic}` : ""),
);
