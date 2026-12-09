// Watches the T3 shell and reports finished, failed, asking and approval two ways:
// - Even Hub notify: the Even app on the phone polls POST /even/notify through Tailscale Serve,
//   and the glasses show the card under this app's name. A poll takes alerts, so only the
//   operator's login may poll (tailnet/trust.ts); a refused poll is logged and takes nothing.
// - ntfy, when NTFY_TOPIC is set: an Android notification that the Even app can mirror.
// It watches the home T3 and, with T3VEN_HUB_TOKEN (a session there that may list its links and ask
// for a credential, tailnet/fleet.ts), every machine it links to, on read-only sessions kept in
// NOTIFY_MACHINES_FILE (default ~/.config/t3ven/notify-machines.json). Every push names its machine.
// By default it only alerts on this checkout's demo threads; T3VEN_NOTIFY_ALL=1 lifts that fence.
// It finds T3 as tailnet/origin.ts says, and answers GET /even/v1/status with its hold on T3.
// On bob it runs as a user service: scripts/services.sh install.
import { appendFileSync } from "node:fs";
import { compose, emptyOutbox, enqueue, initialWatch, said, step, type Alert, type Push, type Watch } from "../notify/core.ts";
import { notifyRoutes, type Mailbox } from "../notify/http.ts";
import { homedir } from "node:os";
import { join } from "node:path";
import { connectT3, type T3Client } from "../src/t3/client.ts";
import { HOME_MACHINE, type Machine, type MachineId, type ShellItem } from "../src/t3/types.ts";
import { startFleet, tokenHub } from "../tailnet/fleet.ts";
import { demoTag } from "./lib/tag.ts";
import { refusalLog } from "../tailnet/refused.ts";
import { loadTrust } from "../tailnet/trust.ts";
import { t3Log, t3Origin } from "../tailnet/origin.ts";

const t3 = t3Origin();
const token = process.env.VITE_T3_TOKEN;
const port = Number(process.env.NOTIFY_PORT ?? 8791);
const ntfy = (process.env.NTFY_URL ?? "http://127.0.0.1:8090").replace(/\/+$/, "");
const topic = process.env.NTFY_TOPIC;
const click = process.env.NTFY_CLICK;
const logFile = process.env.NOTIFY_LOG;
const only = process.env.T3VEN_NOTIFY_ALL === "1" ? "" : demoTag();
if (!token) throw new Error("Need VITE_T3_TOKEN.");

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

const box: Mailbox = { outbox: emptyOutbox(), watches: new Map<MachineId, Watch>() };

/** The client of the alert's machine: the home T3's, or the fleet's session there. */
const clientOf = (id: MachineId): T3Client | null => (id === HOME_MACHINE ? client : (fleet?.client(id) ?? null));

async function deliver(alert: Alert) {
  const feed = await clientOf(alert.machine?.id ?? HOME_MACHINE)?.readThread(alert.threadId).catch(() => null);
  const push = compose(alert, feed ? said(feed) : { reply: null, question: null });
  box.outbox = enqueue(box.outbox, alert, push);
  log({ route: "even-outbox", alert, push });
  if (topic) await sendNtfy(push);
}

// Only the operator's poll takes alerts: the Even app on their phone, through Tailscale Serve.
const trust = loadTrust(console.error);
if (!trust) console.error("notify: no operator login, so every Even poll is refused and alerts wait; see the tailnet line above");

/** One machine's shell items: its own watch, seeded by its first snapshot. A machine asleep keeps its watch, so its stops while away alert on its return, as the home T3's do after a reconnect. */
function shell(machine: Machine, items: ShellItem[]) {
  const r = step(box.watches.get(machine.id) ?? initialWatch(), items, only, machine);
  box.watches.set(machine.id, r.watch);
  for (const alert of r.alerts) deliver(alert).catch((e) => console.error(`deliver failed: ${e}`));
}

/** The home T3 as its own descriptor names it, so its pushes name it too. Unnamed if T3 is away when the notifier starts. */
async function homeLabel(): Promise<string> {
  try {
    const d = (await (await fetch(`${t3.origin()}/.well-known/t3/environment`)).json()) as { label?: unknown };
    return typeof d.label === "string" ? d.label : "";
  } catch {
    return "";
  }
}
const home: Machine = { id: HOME_MACHINE, label: await homeLabel() };
const client = connectT3({
  origin: t3.origin,
  token,
  ...t3Log(console.error),
  onShellItems: (items) => shell(home, items),
});
Bun.serve({ hostname: "127.0.0.1", port, fetch: notifyRoutes(box, { trust, log, refused: refusalLog({ trust, log: console.error }), health: () => client.health() }) });
const hubToken = process.env.T3VEN_HUB_TOKEN;
if (!hubToken) console.error("notify: no T3VEN_HUB_TOKEN, so only this T3's threads alert; scripts/services.sh install issues one");
const fleet = hubToken
  ? startFleet({
      hub: tokenHub(t3.origin, hubToken, console.error),
      file: process.env.NOTIFY_MACHINES_FILE ?? join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "t3ven", "notify-machines.json"),
      label: "t3ven-notify",
      shell,
      gone: () => {},
      log: (line) => console.error(`notify: ${line}`),
      ...(process.env.T3VEN_MACHINES_REFRESH_MS && { refreshMs: Number(process.env.T3VEN_MACHINES_REFRESH_MS) }),
    })
  : null;
console.error(
  `notify: T3 from ${t3.from}; watching ${only ? `threads titled "${only}..."` : "all threads"}; Even poll at http://127.0.0.1:${port}/even/notify` +
    (topic ? `; ntfy ${ntfy}/${topic}` : ""),
);
