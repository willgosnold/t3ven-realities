#!/usr/bin/env bun
// Serves dist/ on a local port, so Tailscale Serve can mount pocket at /t3ven on T3's HTTPS name,
// and POST .../v1/session, which gives the operator's own pages a T3 session over the tailnet
// (tailnet/session.ts), .../v1/refused, the pages it refused with the operator's login
// (tailnet/refused.ts), and .../v1/machines, the T3 servers the home T3 links to, with a pairing
// credential for each (tailnet/machines.ts). See docs/GO-LIVE.md.
//
//   bun scripts/serve-dist.ts [--host 127.0.0.1] [--port 8792] [--mount /t3ven] [--label t3ven]
//
// Tailscale may or may not strip the mount path, so a path works with it or without it.
import { existsSync, statSync } from "node:fs";
import { join, normalize } from "node:path";
import { parseArgs } from "node:util";
import { repoRoot } from "./lib/tag.ts";
import { refusalLog } from "../tailnet/refused.ts";
import { sessionRoute, t3Issue } from "../tailnet/session.ts";
import { HUB_SCOPES, machinesRoute, t3Hub } from "../tailnet/machines.ts";
import { homedir } from "node:os";
import { caller, funnelRefused, loadTrust } from "../tailnet/trust.ts";

const { values } = parseArgs({
  options: {
    host: { type: "string", default: "127.0.0.1" },
    port: { type: "string", default: "8792" },
    mount: { type: "string", default: "/t3ven" },
    label: { type: "string", default: "t3ven" },
  },
});
const root = join(repoRoot, "dist");
const mount = values.mount.replace(/\/+$/, "");

/** The file under dist/ for a request path, or null. Never a path outside dist/. */
function fileFor(pathname: string): string | null {
  const rel = normalize(decodeURIComponent(pathname).replace(new RegExp(`^${mount}(?=/|$)`), "")).replace(/^\/+/, "");
  const file = join(root, rel);
  if (!file.startsWith(root + "/") || !existsSync(file) || !statSync(file).isFile()) return null;
  return file;
}

const trust = loadTrust();
const refused = refusalLog({ trust, log: console.log });
const session = sessionRoute({ trust, issue: t3Issue(), labelPrefix: values.label, log: console.log, refused });

/** The home T3 as T3 itself records where it runs, unless T3VEN_T3_ORIGIN says otherwise. */
async function t3Origin(): Promise<string> {
  if (process.env.T3VEN_T3_ORIGIN) return process.env.T3VEN_T3_ORIGIN;
  const runtime = (await Bun.file(join(homedir(), ".t3/userdata/server-runtime.json")).json()) as { origin?: string };
  if (!runtime.origin) throw new Error("server-runtime.json names no origin");
  return runtime.origin;
}
const machines = machinesRoute({
  trust,
  log: console.log,
  // Read when asked, so the service follows T3 to a new port after a restart.
  hub: {
    list: async () => (await hub()).list(),
    pair: async (id) => (await hub()).pair(id),
  },
});
let hubFor: { origin: string; hub: ReturnType<typeof t3Hub> } | null = null;
async function hub() {
  const origin = await t3Origin();
  if (hubFor?.origin !== origin) hubFor = { origin, hub: t3Hub({ origin, issue: t3Issue("30d", undefined, HUB_SCOPES), log: console.log }) };
  return hubFor.hub;
}

const server = Bun.serve({
  hostname: values.host,
  port: Number(values.port),
  fetch(req) {
    const { pathname } = new URL(req.url);
    if (caller(req.headers, trust).kind === "funnel") return funnelRefused();
    const route = pathname.replace(new RegExp(`^${mount}(?=/)`), "");
    if (route === "/v1/session") return session(req);
    if (route === "/v1/refused") return refused.route(req);
    if (route.startsWith("/v1/machines")) return machines(req, route);
    if (pathname === "/" || pathname === mount || pathname === `${mount}/`) return Response.redirect(`${mount}/pocket.html`, 302);
    const file = fileFor(pathname);
    if (!file) return new Response("not found", { status: 404 });
    // Hashed assets never change. Pages and the manifest must, after a rebuild.
    const cache = file.includes("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
    return new Response(Bun.file(file), { headers: { "cache-control": cache } });
  },
});
console.log(`pocket: serving ${root} on http://${server.hostname}:${server.port}${mount}/pocket.html`);
