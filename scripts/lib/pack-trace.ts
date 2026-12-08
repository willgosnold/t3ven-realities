// Preloaded into `evenhub pack` by scripts/pack.ts. An .ehpk is an opaque binary, so this records
// what went into one instead: every file the packer reads, and the text of the app.json it stamps.
import { appendFileSync } from "node:fs";

const fs = require("node:fs") as typeof import("node:fs");
const trace = process.env.T3VEN_PACK_TRACE!;
const read = fs.readFileSync;
fs.readFileSync = function (path: unknown, ...rest: unknown[]) {
  const out = (read as (...a: unknown[]) => string | Buffer).call(fs, path, ...rest);
  if (typeof path === "string" && !path.includes("node_modules") && !path.startsWith("/proc/")) {
    const manifest = path.endsWith("app.json") ? String(out) : undefined;
    appendFileSync(trace, JSON.stringify({ path, bytes: out.length, manifest }) + "\n");
  }
  return out;
} as typeof fs.readFileSync;
