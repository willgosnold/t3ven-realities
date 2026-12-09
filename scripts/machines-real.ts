#!/usr/bin/env bun
// Proves the machines path against real T3, not the fake: two throwaway T3 servers, each with a
// temporary home and port, never the operator's. "home" links to "laptop" at full access, as the
// operator does once in T3 Code. Then the pocket service's hub (tailnet/machines.ts) lists home's
// links and gets a credential from the laptop, the app's pairing redeems it at the laptop
// (src/config/machines.ts), and a client on that session streams the laptop's shell live.
// Then the services: the digest service and the notifier on "home", each with its own session there
// (tailnet/fleet.ts), hold read-only sessions on the laptop; one short Claude Haiku turn on the
// laptop gets a digest (its reply fits, so no digest model is called) and a notification that names
// the laptop.
//
//   bun scripts/machines-real.ts [--t3 <path to the t3 binary>]
//
// The binary defaults to the newest nightly under ~/.t3/runtime/versions. Both servers and their
// homes are removed at the end, pass or fail.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { pairMachine } from "../src/config/machines.ts";
import type { Origin } from "../src/config/session.ts";
import { connectT3, type T3Client } from "../src/t3/client.ts";
import type { ShellItem } from "../src/t3/types.ts";
import { HUB_SCOPES, machinesRoute, t3Hub } from "../tailnet/machines.ts";
import { t3Issue } from "../tailnet/session.ts";
import { FLEET_HUB_SCOPES, tokenHub } from "../tailnet/fleet.ts";
import { startDigest } from "../digest/service.ts";
import { stubSummarize } from "../digest/model.ts";
import { launchThread } from "../src/t3/commands.ts";
import { writeFileSync } from "node:fs";

const { values } = parseArgs({ options: { t3: { type: "string" } } });
const versions = join(homedir(), ".t3/runtime/versions");
const bin = values.t3 ?? join(versions, readdirSync(versions).filter((v) => v.includes("nightly")).sort().at(-1)!, "t3");

const servers: { proc: ChildProcess; home: string }[] = [];
/** The services' processes and folders, beside the servers. */
const procs: ChildProcess[] = [];
const temp: string[] = [];
function cleanup() {
  for (const p of procs) p.kill("SIGTERM");
  for (const s of servers) {
    s.proc.kill("SIGTERM");
    rmSync(s.home, { recursive: true, force: true });
  }
  for (const dir of temp) rmSync(dir, { recursive: true, force: true });
}
process.on("exit", cleanup);

const say = (line: string) => console.log(`machines-real: ${line}`);
const freePort = () => {
  const s = Bun.serve({ port: 0, fetch: () => new Response() });
  const p = s.port!;
  s.stop(true);
  return p;
};

/** A T3 server of its own: its own home and port on loopback. */
async function server(name: string): Promise<{ origin: Origin; home: string }> {
  const home = mkdtempSync(join(tmpdir(), `t3ven-machines-${name}-`));
  const port = freePort();
  const proc = spawn(bin, ["serve", "--base-dir", home, "--port", String(port), "--host", "127.0.0.1", "--no-browser"], {
    env: { ...process.env, T3CODE_HOME: home },
    stdio: "ignore",
  });
  servers.push({ proc, home });
  const origin = `http://127.0.0.1:${port}` as Origin;
  for (let i = 0; i < 120; i++) {
    const ok = await fetch(`${origin}/.well-known/t3/environment`).then((r) => r.ok, () => false);
    if (ok) return { origin, home };
    await Bun.sleep(500);
  }
  throw new Error(`${name} never answered at ${origin}`);
}

const cli = (home: string, args: string[]) => {
  const r = spawnSync(bin, [...args, "--base-dir", home], { env: { ...process.env, T3CODE_HOME: home }, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`t3 ${args.join(" ")} failed: ${r.stderr.trim().slice(0, 300)}`);
  return r.stdout;
};
const adminToken = (home: string) => cli(home, ["auth", "session", "issue", "--ttl", "10m", "--token-only"]).trim();

async function live(origin: Origin, token: string, onShellItems?: (items: ShellItem[]) => void): Promise<T3Client> {
  let ready!: () => void;
  const up = new Promise<void>((r) => (ready = r));
  const client = connectT3({ origin, token, onStatus: (s) => s === "live" && ready(), ...(onShellItems && { onShellItems }) });
  await Promise.race([up, Bun.sleep(10_000).then(() => Promise.reject(new Error(`${origin} never went live`)))]);
  return client;
}

say(`T3 binary ${bin}`);
const [home, laptop] = await Promise.all([server("home"), server("laptop")]);
say(`home at ${home.origin}, laptop at ${laptop.origin}`);

// The operator's one step, done here on throwaway servers: Linked environments on in both, then
// home links to the laptop at full access with a pairing code from the laptop.
for (const [s, name] of [[home, "home"], [laptop, "laptop"]] as const) {
  const admin = await live(s.origin, adminToken(s.home));
  await admin.request("server.updateSettings", { patch: { linkedEnvironmentsEnabled: true, environmentName: name } });
  admin.close();
}
const code = (JSON.parse(cli(laptop.home, ["auth", "pairing", "create", "--ttl", "5m", "--json"])) as { credential?: string; code?: string });
const pairingCode = code.credential ?? code.code;
if (!pairingCode) throw new Error(`t3 auth pairing create printed no code: ${JSON.stringify(code)}`);
const admin = await live(home.origin, adminToken(home.home));
const link = (await admin.request("peerLinks.link", { url: laptop.origin, pairingCode, access: "full-access" })) as { environmentId: string; label: string };
admin.close();
say(`home linked to ${link.label} (${link.environmentId}) at full access`);

// What bob's pocket service does: its own session on home, then the links and a credential.
const issue = (label: string) => t3Issue("10m", bin, HUB_SCOPES)(label);
process.env.T3CODE_HOME = home.home;
const hub = t3Hub({ origin: home.origin, issue, log: say });
const machines = await hub.list();
say(`hub lists ${JSON.stringify(machines)}`);
const machine = machines.find((m) => m.id === link.environmentId);
if (!machine) throw new Error("the hub did not list the linked laptop");

// What the app does: the pocket service's route, asked as the operator over the tailnet, then the
// credential redeemed at the laptop itself.
const route = machinesRoute({ trust: { login: "op@tailnet", origins: [] }, hub, log: say });
const service = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(req) {
    const headers = new Headers(req.headers);
    headers.set("tailscale-user-login", "op@tailnet");
    return route(new Request(req, { headers }), new URL(req.url).pathname.replace(/^\/t3ven/, ""));
  },
});
const paired = await pairMachine(`http://127.0.0.1:${service.port}` as Origin, machine.id, { fetch, now: Date.now, allowed: () => true, clientLabel: "T3ven machines-real" });
service.stop(true);
if (!paired.ok) throw new Error(`no session on the laptop: ${JSON.stringify(paired)}`);
say(`a session on the laptop at ${paired.session.origin}, named ${paired.session.serverName}`);

let threads = -1;
const onLaptop = await live(paired.session.origin, paired.session.token, (items) => {
  for (const i of items) if (i.kind === "snapshot" && !i.enrichment) threads = i.threads.length;
});
for (let i = 0; i < 40 && threads < 0; i++) await Bun.sleep(250);
onLaptop.close();
if (threads < 0) throw new Error("the laptop's shell never arrived on the paired session");
say(`the laptop's shell streams live on that session: ${threads} threads`);

// The services on "home": each its own session there that may list links and ask for a credential.
const serviceToken = (label: string) => t3Issue("10m", bin, FLEET_HUB_SCOPES)(label).then((i) => i.token);
const readToken = cli(home.home, ["auth", "session", "issue", "--scope", "orchestration:read", "--ttl", "10m", "--token-only"]).trim();
const work = mkdtempSync(join(tmpdir(), "t3ven-machines-services-"));
temp.push(work);
const digest = startDigest({
  t3: { origin: home.origin, token: readToken },
  machines: { hub: tokenHub(home.origin, await serviceToken("t3ven-digest-machines"), say), file: join(work, "digest-machines.json"), refreshMs: 2000 },
  only: "",
  summarize: stubSummarize,
  settingsFile: join(work, "digest.json"),
  defaultModel: "haiku",
  log: (e) => ["digest", "machines", "read-failed"].includes(String((e as { event?: unknown }).event)) && say(`digest ${JSON.stringify(e)}`),
});
const notifyPort = freePort();
writeFileSync(join(work, "tailnet.json"), JSON.stringify({ login: "op@tailnet" }));
const notifier = spawn("bun", [join(import.meta.dir, "notify-watch.ts")], {
  env: { ...process.env, VITE_T3_ORIGIN: home.origin, VITE_T3_TOKEN: readToken, T3VEN_HUB_TOKEN: await serviceToken("t3ven-notify-machines"), T3VEN_MACHINES_REFRESH_MS: "2000", T3VEN_NOTIFY_ALL: "1", NOTIFY_PORT: String(notifyPort), NOTIFY_MACHINES_FILE: join(work, "notify-machines.json"), T3VEN_TAILNET_FILE: join(work, "tailnet.json"), NTFY_TOPIC: "" },
  stdio: ["ignore", "pipe", "pipe"],
});
procs.push(notifier);
let notifyLog = "";
notifier.stdout!.on("data", (d) => (notifyLog += d));
notifier.stderr!.on("data", (d) => (notifyLog += d));
const until = async (what: string, check: () => boolean | Promise<boolean>, ms = 60_000) => {
  for (const end = Date.now() + ms; !(await check()); await Bun.sleep(250)) if (Date.now() > end) throw new Error(`never: ${what}`);
};
await until("the digest's session on the laptop", () => digest.status().machines === 1);
await until("the notifier's session on the laptop", () => notifyLog.includes("machines: paired with laptop"));
const sessions = JSON.parse(cli(laptop.home, ["auth", "session", "list", "--json"])) as { client?: { label?: string }; scopes?: string[] }[];
const services = sessions.filter((s) => /^t3ven-(digest|notify)/.test(s.client?.label ?? "")).map((s) => `${s.client!.label}: ${(s.scopes ?? []).join(" ")}`);
say(`the services' sessions on the laptop: ${JSON.stringify(services)}`);
if (services.length !== 2 || services.some((s) => !s.endsWith(": orchestration:read"))) throw new Error("the services' sessions on the laptop are not two read-only sessions");

// One short turn on the laptop, in a throwaway project there.
const project = mkdtempSync(join(tmpdir(), "t3ven-machines-rig-"));
temp.push(project);
cli(laptop.home, ["project", "add", "--title", "rig", project]);
const laptopAdmin = adminToken(laptop.home);
const { projects } = (await (await fetch(`${laptop.origin}/api/projects`, { headers: { authorization: `Bearer ${laptopAdmin}` } })).json()) as { projects: { id: string; workspaceRoot: string }[] };
const projectId = projects.find((p) => p.workspaceRoot === project)?.id;
if (!projectId) throw new Error("the throwaway project did not register on the laptop");
const driver = await live(laptop.origin, laptopAdmin);
const { threadId } = (await driver.run(launchThread({ projectId, title: "bench the new kernel", text: "Reply with exactly this one line and nothing else: Bench done, the new kernel is 4% faster.", model: { instanceId: "claudeAgent", model: "claude-haiku-5-5" }, runtimeMode: "full-access" }))) as { threadId: string };
driver.close();
say(`a turn on the laptop: thread ${threadId}`);
const on = (id: string) => fetch(`${digest.url}/v1/digest?threads=${encodeURIComponent(threadId)}&machine=${id}`, { headers: { authorization: `Bearer ${readToken}` } }).then((r) => r.json() as Promise<{ digests: unknown[] }>);
await until("the laptop turn's digest", async () => (await on(machine.id)).digests.length > 0, 180_000);
say(`its digest, keyed by the laptop: ${JSON.stringify((await on(machine.id)).digests[0])}`);
const poll = () => fetch(`http://127.0.0.1:${notifyPort}/even/notify`, { method: "POST", headers: { "tailscale-user-login": "op@tailnet" }, body: "{}" }).then((r) => r.json() as Promise<{ notification: { available: boolean; title?: string } }>);
let card: { available: boolean; title?: string } = { available: false };
await until("the notification", async () => (card = (await poll()).notification).available, 60_000);
say(`its notification: ${JSON.stringify(card.title)}`);
if (!card.title?.endsWith("  laptop")) throw new Error("the notification does not name the laptop");
digest.stop();
say("PASS");
// A T3 writes its settings as it stops, so wait for each before its home goes.
await Promise.all([...procs, ...servers.map((s) => s.proc)].map((p) => (p.exitCode !== null ? null : new Promise((r) => (p.once("exit", r), p.kill("SIGTERM"))))));
process.exit(0);
