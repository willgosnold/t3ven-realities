#!/usr/bin/env bun
// Serves dist/ on a local port, so Tailscale Serve can mount pocket at /t3ven on T3's HTTPS name.
// See docs/GO-LIVE.md.
//
//   bun scripts/serve-dist.ts [--host 127.0.0.1] [--port 8792] [--mount /t3ven]
//
// Tailscale may or may not strip the mount path, so a path works with it or without it.
import { existsSync, statSync } from "node:fs";
import { join, normalize } from "node:path";
import { parseArgs } from "node:util";
import { repoRoot } from "./lib/tag.ts";

const { values } = parseArgs({
  options: {
    host: { type: "string", default: "127.0.0.1" },
    port: { type: "string", default: "8792" },
    mount: { type: "string", default: "/t3ven" },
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

const server = Bun.serve({
  hostname: values.host,
  port: Number(values.port),
  fetch(req) {
    const { pathname } = new URL(req.url);
    if (pathname === "/" || pathname === mount || pathname === `${mount}/`) return Response.redirect(`${mount}/pocket.html`, 302);
    const file = fileFor(pathname);
    if (!file) return new Response("not found", { status: 404 });
    // Hashed assets never change. Pages and the manifest must, after a rebuild.
    const cache = file.includes("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
    return new Response(Bun.file(file), { headers: { "cache-control": cache } });
  },
});
console.log(`pocket: serving ${root} on http://${server.hostname}:${server.port}${mount}/pocket.html`);
