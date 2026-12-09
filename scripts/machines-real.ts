#!/usr/bin/env bun
// Proves the machines path against real T3, not the fake: two throwaway T3 servers, each with a
// temporary home and port, never the operator's. "home" links to "laptop" at full access, as the
// operator does once in T3 Code. Then the pocket service's hub (tailnet/machines.ts) lists home's
// links and gets a credential from the laptop, the app's pairing redeems it at the laptop
// (src/config/machines.ts), and a client on that session streams the laptop's shell live.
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

const { values } = parseArgs({ options: { t3: { type: "string" } } });
const versions = join(homedir(), ".t3/runtime/versions");
const bin = values.t3 ?? join(versions, readdirSync(versions).filter((v) => v.includes("nightly")).sort().at(-1)!, "t3");

const servers: { proc: ChildProcess; home: string }[] = [];
function cleanup() {
  for (const s of servers) {
    s.proc.kill("SIGTERM");
    rmSync(s.home, { recursive: true, force: true });
  }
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
for (const s of [home, laptop]) {
  const admin = await live(s.origin, adminToken(s.home));
  await admin.request("server.updateSettings", { patch: { linkedEnvironmentsEnabled: true } });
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
say("PASS");
process.exit(0);
