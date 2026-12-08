// Packs the build the operator installs: bun scripts/pack.ts
//
// 1. scripts/check-build.ts builds dist/ and fails if it carries a dev token, origin or secret.
// 2. dist/ and the notification widget (notify/widget/) are staged together.
// 3. `evenhub pack` runs with a trace of every file it reads, since an .ehpk is an opaque binary.
// 4. Every traced file is scanned for this machine's secrets, and the widget's endpoints are
//    checked against app.json's whitelist.
// Prints the stamped manifest and the file list, and writes t3ven-<version>.ehpk at the repo root.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { repoRoot } from "./lib/tag.ts";

const run = (cmd: string, args: string[], env: Record<string, string | undefined> = process.env) => {
  const r = spawnSync(cmd, args, { cwd: repoRoot, env, stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" });
  if (r.status !== 0) {
    console.error(r.stdout);
    throw new Error(`${cmd} ${args.join(" ")} failed`);
  }
  return r.stdout;
};

process.stdout.write(run("bun", ["scripts/check-build.ts"]));

const app = JSON.parse(readFileSync(join(repoRoot, "app.json"), "utf8"));
const whitelist: string[] = app.permissions.find((p: { name: string }) => p.name === "network")?.whitelist ?? [];
const widget = JSON.parse(readFileSync(join(repoRoot, "notify", "widget", "manifest.json"), "utf8"));
for (const url of [widget.data.endpoint, widget.data.request.url, widget.notify.endpoint]) {
  if (!whitelist.includes(new URL(url).origin)) throw new Error(`widget endpoint ${url} is not under an app.json origin`);
}

const work = mkdtempSync(join(tmpdir(), "t3ven-pack-"));
const staged = join(work, "dist");
cpSync(join(repoRoot, "dist"), staged, { recursive: true });
mkdirSync(join(staged, "widget"));
for (const f of ["manifest.json", "layout.json"]) cpSync(join(repoRoot, "notify", "widget", f), join(staged, "widget", f));

const out = join(repoRoot, `t3ven-${app.version}.ehpk`);
const trace = join(work, "trace.jsonl");
const cli = join(repoRoot, "node_modules", "@evenrealities", "evenhub-cli", "main.js");
const packed = JSON.parse(
  run("bun", ["--preload", join(repoRoot, "scripts", "lib", "pack-trace.ts"), cli, "pack", "app.json", staged, "-o", out, "--sdk-ver", "0.0.16", "--json"], {
    ...process.env,
    T3VEN_PACK_TRACE: trace,
  }),
);

type Read = { path: string; bytes: number; manifest?: string };
const reads: Read[] = readFileSync(trace, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const files = reads.filter((r) => r.path.startsWith(staged));
const stamped = reads.filter((r) => r.manifest).at(-1)?.manifest ?? "";

// This machine's secrets. Values are compared, never printed.
const secrets: Record<string, string> = {};
if (process.env.VITE_T3_TOKEN) secrets["T3 token in .env.local"] = process.env.VITE_T3_TOKEN;
const earSecret = join(process.env.EAR_CACHE ?? join(homedir(), ".cache", "t3ven-ear"), "secret");
if (existsSync(earSecret)) secrets["ear secret"] = readFileSync(earSecret, "utf8").trim();
const notifyEnv = join(homedir(), ".config", "t3ven", "notify.env");
if (existsSync(notifyEnv)) {
  const token = /^VITE_T3_TOKEN=(.+)$/m.exec(readFileSync(notifyEnv, "utf8"))?.[1];
  if (token) secrets["notifier token"] = token;
}
let leaks = 0;
for (const [label, value] of Object.entries(secrets)) {
  const hits = files.filter((f) => readFileSync(f.path).includes(value)).length + (stamped.includes(value) ? 1 : 0);
  leaks += hits;
  console.log(`${label}: ${hits ? `FOUND in ${hits} packed files` : "not in the package"}`);
}

console.log(`\nstamped app.json:\n${stamped}\n`);
console.log(`${files.length} files packed:`);
for (const f of files) console.log(`  ${String(f.bytes).padStart(7)}  ${f.path.slice(staged.length + 1)}`);
rmSync(work, { recursive: true, force: true });
if (leaks || !files.some((f) => f.path.endsWith("widget/manifest.json"))) {
  rmSync(out, { force: true });
  console.error(leaks ? "\nA secret is in the package. Deleted it." : "\nThe widget is not in the package. Deleted it.");
  process.exit(1);
}
console.log(`\n${packed.path} (${packed.size} bytes, ${packed.package_id} ${packed.version}, min app ${packed.min_app_version})`);
