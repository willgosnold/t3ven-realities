// Packs a private build with the notify widget: bun scripts/notify-pack.ts [https://host:port]
// The Even app polls <origin>/even/notify. Serve it over HTTPS on the tailnet first, for example
// `tailscale serve --bg --https=8444 http://127.0.0.1:8791`.
import { $ } from "bun";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repoRoot } from "./lib/tag.ts";

const origin = (process.argv[2] ?? "https://bob.tail3b824a.ts.net:8444").replace(/\/+$/, "");
if (!origin.startsWith("https://")) throw new Error("Even only polls HTTPS endpoints in a packaged build.");

const work = mkdtempSync(join(tmpdir(), "t3ven-pack-"));
await $`bun run build`.cwd(repoRoot).quiet();
cpSync(join(repoRoot, "dist"), join(work, "dist"), { recursive: true });
mkdirSync(join(work, "dist", "widget"));
const manifest = readFileSync(join(repoRoot, "notify", "widget", "manifest.json"), "utf8").replaceAll("https://bob.tail3b824a.ts.net:8444", origin);
writeFileSync(join(work, "dist", "widget", "manifest.json"), manifest);
cpSync(join(repoRoot, "notify", "widget", "layout.json"), join(work, "dist", "widget", "layout.json"));
const app = JSON.parse(readFileSync(join(repoRoot, "app.json"), "utf8"));
writeFileSync(join(work, "app.json"), JSON.stringify({ ...app, min_app_version: "2.5.0" }, null, 2));
const out = join(work, "t3ven-notify.ehpk");
await $`bunx evenhub pack ${join(work, "app.json")} ${join(work, "dist")} -o ${out} --sdk-ver 0.0.16 --enforce-manual-version`.cwd(repoRoot);
console.log(out);
