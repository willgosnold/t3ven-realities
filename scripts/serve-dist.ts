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
import { caller, funnelRefused, loadTrust } from "../tailnet/trust.ts";
import { t3Origin } from "../tailnet/origin.ts";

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

// The home T3 as tailnet/origin.ts finds it, asked again before every connect, so the route follows T3 to a new port.
const t3 = t3Origin();
const machines = machinesRoute({ trust, log: console.log, hub: t3Hub({ origin: t3.origin, issue: t3Issue("30d", undefined, HUB_SCOPES), log: console.log }) });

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
console.log(`pocket: serving ${root} on http://${server.hostname}:${server.port}${mount}/pocket.html; T3 from ${t3.from}`);
