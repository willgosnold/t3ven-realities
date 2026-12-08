// Builds the app as for production and fails if the build carries the dev token, origin,
// title filter or ear secret. Bun loads .env.local, so on a dev machine this checks the real
// token. In CI, or with no .env.local, it checks a made-up one. The origin, filter and ear secret
// are always made up: the real dev origin is also in app.json's whitelist and so belongs in the
// build, and a made-up secret proves the ear's is left out without reading the real one.
//
//   bun scripts/check-build.ts
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "./lib/tag.ts";

const canary = `t3ven-canary-${crypto.randomUUID()}`;
const realToken = process.env.VITE_T3_TOKEN;
const secrets = {
  [realToken ? "token from .env.local" : "made-up token"]: realToken || canary,
  "made-up origin": `https://${canary}.invalid`,
  "made-up title filter": `${canary}-filter`,
  "made-up ear secret": `${canary}-ear`,
};

const env = {
  ...process.env,
  VITE_T3_TOKEN: secrets[realToken ? "token from .env.local" : "made-up token"],
  VITE_T3_ORIGIN: secrets["made-up origin"],
  VITE_T3_TITLE_FILTER: secrets["made-up title filter"],
  VITE_EAR_SECRET: secrets["made-up ear secret"],
};
const build = spawnSync("bun", ["x", "vite", "build"], { cwd: repoRoot, env, encoding: "utf8" });
if (build.status !== 0) {
  console.error(build.stdout, build.stderr);
  process.exit(1);
}

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
const dist = files(join(repoRoot, "dist"));
let leaks = 0;
for (const [label, value] of Object.entries(secrets)) {
  const hits = dist.filter((f) => readFileSync(f).includes(value));
  leaks += hits.length;
  console.log(`${label}: ${hits.length ? `FOUND in ${hits.map((f) => f.slice(repoRoot.length + 1)).join(", ")}` : "not found"}`);
}
console.log(`searched ${dist.length} files in dist/`);
if (leaks) process.exit(1);
