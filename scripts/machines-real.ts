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
import { parseArgs } from "node:util";
import { pairMachine } from "../src/config/machines.ts";
import type { Origin } from "../src/config/session.ts";
import { HUB_SCOPES, machinesRoute, t3Hub } from "../tailnet/machines.ts";
import { t3Issue } from "../tailnet/session.ts";
import { enableLinks, link as linkTo, live, t3Binary, throwawayServer } from "./lib/throwaway-t3.ts";

const { values } = parseArgs({ options: { t3: { type: "string" } } });
const bin = t3Binary(values.t3);
const say = (line: string) => console.log(`machines-real: ${line}`);

say(`T3 binary ${bin}`);
const [home, laptop] = await Promise.all([throwawayServer(bin, "home"), throwawayServer(bin, "laptop")]);
say(`home at ${home.origin}, laptop at ${laptop.origin}`);

// The operator's one step, done here on throwaway servers: Linked environments on in both, then
// home links to the laptop at full access with a pairing code from the laptop.
for (const s of [home, laptop]) await enableLinks(bin, s);
const link = await linkTo(bin, home, laptop);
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
