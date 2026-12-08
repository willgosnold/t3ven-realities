// What a deploy must redo, read from git at one commit: a stamp per long-running unit in
// deploy/systemd, one for the APK and one for the maps. A unit's stamp covers its unit file, every
// file its entry imports however deep, its own folder (files it reads at run time), the lockfile,
// and for pocket, whose unit builds the app first, everything the build reads. The same commit
// gives the same stamps, so `scripts/deploy.sh` restarts a unit only when its stamp moved.
import { createHash } from "node:crypto";

/** What `bun run build`, pocket's ExecStartPre, reads: the whole app. */
const BUILD_INPUTS = ["src", "public", "labs", "dev", "index.html", "pocket.html", "vite.config.ts", "tsconfig.json", "app.json"];
/** Every service runs on these. */
const SHARED = ["package.json", "bun.lock"];
const SCANNED = /\.(ts|tsx|js|mjs)$/;

function git(repo: string, args: string[]): string {
  const r = Bun.spawnSync(["git", ...args], { cwd: repo });
  if (r.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr.toString().trim()}`);
  return r.stdout.toString();
}

/** Every file and folder at `ref`, by path: its object id, and whether it is a folder. */
function objects(repo: string, ref: string): Map<string, { id: string; folder: boolean }> {
  const all = new Map<string, { id: string; folder: boolean }>();
  for (const line of git(repo, ["ls-tree", "-r", "-t", "--full-tree", ref]).split("\n")) {
    const m = /^\d+ (\w+) (\w+)\t(.+)$/.exec(line);
    if (m) all.set(m[3]!, { id: m[2]!, folder: m[1] === "tree" });
  }
  return all;
}

const normal = (path: string): string => {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return out.join("/");
};

/** The files `entry` runs, itself included: relative imports followed through the tree at the ref. */
function closure(repo: string, tree: ReturnType<typeof objects>, entry: string): string[] {
  const ts = new Bun.Transpiler({ loader: "ts" });
  const tsx = new Bun.Transpiler({ loader: "tsx" });
  const seen = new Set<string>();
  const todo = [entry];
  while (todo.length) {
    const file = todo.pop()!;
    if (seen.has(file) || !tree.get(file) || tree.get(file)!.folder) continue;
    seen.add(file);
    if (!SCANNED.test(file)) continue;
    const dir = file.split("/").slice(0, -1).join("/");
    for (const { path } of (file.endsWith(".tsx") ? tsx : ts).scanImports(git(repo, ["cat-file", "-p", tree.get(file)!.id]).replace(/^#!.*/, ""))) {
      if (!path.startsWith(".")) continue;
      const base = normal(`${dir}/${path}`);
      const hit = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((p) => tree.get(p)?.folder === false);
      if (hit) todo.push(hit);
    }
  }
  return [...seen].sort();
}

/** What each target runs at `ref`, hashed. `salt` adds what git does not hold, such as bun's version. */
export function stamps(repo: string, ref: string, salt = ""): Record<string, string> {
  const tree = objects(repo, ref);
  const hash = (paths: readonly string[]) =>
    createHash("sha256").update(salt).update(paths.map((p) => `${p} ${tree.get(p)?.id ?? "-"}\n`).join("")).digest("hex").slice(0, 16);
  const out: Record<string, string> = {};
  for (const unit of [...tree.keys()].filter((p) => /^deploy\/systemd\/t3ven-[\w-]+\.service$/.test(p)).sort()) {
    const text = git(repo, ["cat-file", "-p", tree.get(unit)!.id]);
    if (/^Type=oneshot/m.test(text)) continue;
    const entries = [...text.matchAll(/^ExecStart(?:Pre)?=.*@BUN@"?\s+(\S+\.ts)\b/gm)].map((m) => m[1]!);
    const builds = /^ExecStartPre=.*@BUN@"?\s+run build\b/m.test(text);
    const own = entries.map((e) => e.split("/")[0]!).filter((d) => d !== "scripts" && tree.has(d));
    const files = new Set([unit, ...SHARED, ...own, ...entries.flatMap((e) => closure(repo, tree, e)), ...(builds ? BUILD_INPUTS : [])]);
    out[unit.replace(/^deploy\/systemd\/|\.service$/g, "")] = hash([...files].sort());
  }
  out.apk = hash(["android"]);
  out.maps = hash(["docs/map/src"]);
  return out;
}

// `bun scripts/lib/deploy.ts <ref>` prints `<target> <stamp>`, one per line, for scripts/deploy.sh.
if (import.meta.main) {
  const repo = Bun.spawnSync(["git", "rev-parse", "--show-toplevel"]).stdout.toString().trim();
  // A new bun or a moved checkout changes what the units run, though git holds neither.
  for (const [target, stamp] of Object.entries(stamps(repo, process.argv[2] ?? "HEAD", `${repo} ${Bun.version}`))) console.log(`${target} ${stamp}`);
}
