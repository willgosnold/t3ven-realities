import { afterAll, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { stamps } from "./lib/deploy.ts";

/** A throwaway checkout shaped like this one: three services, the APK and the maps. */
const repo = mkdtempSync(join(tmpdir(), "t3ven-deploy-"));
afterAll(() => rmSync(repo, { recursive: true, force: true }));
const git = (...args: string[]) => {
  const r = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: repo });
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  return r.stdout.toString().trim();
};
const write = (path: string, body: string) => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), body);
};
const commit = () => (git("add", "-A"), git("commit", "-qm", "x", "--allow-empty"), git("rev-parse", "HEAD"));

write("deploy/systemd/t3ven-ear.service", `ExecStart=/bin/bash -lc 'exec "@BUN@" ear/main.ts --port 8765'\n`);
write("deploy/systemd/t3ven-notify.service", "ExecStart=@BUN@ scripts/notify-watch.ts\n");
write("deploy/systemd/t3ven-pocket.service", "ExecStartPre=@BUN@ run build\nExecStart=@BUN@ scripts/serve-dist.ts --port 8792\n");
write("deploy/systemd/t3ven-lexicon.service", "Type=oneshot\nExecStart=@BUN@ scripts/lexicon.ts\n");
write("ear/main.ts", `import { say } from "../src/voice/say.ts";\nimport { lexicon } from "./lexicon";\n`);
write("ear/lexicon.ts", "export const lexicon = 1;\n");
write("src/voice/say.ts", `export { x } from "../hud/x.ts";\nexport const say = 1;\n`);
write("src/hud/x.ts", "export const x = 1;\n");
write("scripts/notify-watch.ts", `#!/usr/bin/env bun\nimport { trust } from "../tailnet/trust.ts";\nimport { thing } from "some-package";\n`);
write("scripts/serve-dist.ts", `import { trust } from "../tailnet/trust.ts";\n`);
write("scripts/lexicon.ts", "export {};\n");
write("tailnet/trust.ts", "export const trust = 1;\n");
write("android/app/Main.kt", "fun main() {}\n");
write("docs/map/src/bob.json", "{}\n");
write("README.md", "hi\n");
write("bun.lock", "{}\n");
git("init", "-q");
const base = stamps(repo, commit());

/** Which targets a commit changes, against the first one. */
function changedBy(edit: () => void): string[] {
  git("checkout", "-q", "-B", `t${Math.random()}`, git("rev-list", "--max-parents=0", "HEAD"));
  edit();
  const now = stamps(repo, commit());
  return Object.keys(now).filter((k) => now[k] !== base[k]).sort();
}

test("the plan covers each long-running unit, the APK and the maps; the nightly oneshot restarts nothing", () => {
  expect(Object.keys(base).sort()).toEqual(["apk", "maps", "t3ven-ear", "t3ven-notify", "t3ven-pocket"]);
});

test("a file a service imports, however deep, changes that service and no other", () => {
  expect(changedBy(() => write("tailnet/trust.ts", "export const trust = 2;\n"))).toEqual(["t3ven-notify", "t3ven-pocket"]);
  expect(changedBy(() => write("ear/lexicon.ts", "export const lexicon = 2;\n"))).toEqual(["t3ven-ear"]);
});

test("pocket builds the whole app, so anything under src changes it, with the ear for a file the ear imports", () => {
  expect(changedBy(() => write("src/hud/x.ts", "export const x = 2;\n"))).toEqual(["t3ven-ear", "t3ven-pocket"]);
  expect(changedBy(() => write("src/hud/other.ts", "export const y = 2;\n"))).toEqual(["t3ven-pocket"]);
});

test("a unit's own file changes it; the lockfile changes every service; a doc changes nothing", () => {
  expect(changedBy(() => write("deploy/systemd/t3ven-ear.service", `ExecStart=/bin/bash -lc 'exec "@BUN@" ear/main.ts --port 8766'\n`))).toEqual(["t3ven-ear"]);
  expect(changedBy(() => write("bun.lock", "{ }\n"))).toEqual(["t3ven-ear", "t3ven-notify", "t3ven-pocket"]);
  expect(changedBy(() => write("README.md", "hello\n"))).toEqual([]);
});

test("android/ changes only the APK, and docs/map/src only the maps", () => {
  expect(changedBy(() => write("android/app/Main.kt", "fun main() { }\n"))).toEqual(["apk"]);
  expect(changedBy(() => write("docs/map/src/bob.json", "{ }\n"))).toEqual(["maps"]);
});

test("an import of a folder follows its index file", () => {
  write("ear/main.ts", `import { say } from "../src/voice/say.ts";\nimport { lexicon } from "./lexicon";\nimport { kit } from "./kit";\n`);
  write("ear/kit/index.ts", `export { kit } from "../../tailnet/kit.ts";\n`);
  write("tailnet/kit.ts", "export const kit = 1;\n");
  const with1 = stamps(repo, commit());
  write("tailnet/kit.ts", "export const kit = 2;\n");
  const with2 = stamps(repo, commit());
  expect(with2["t3ven-ear"]).not.toBe(with1["t3ven-ear"]);
  expect(with2["t3ven-notify"]).toBe(with1["t3ven-notify"]);
});

/**
 * scripts/deploy.sh for real, in a throwaway home: a bare remote and bob's checkout cloned from it,
 * with the real deploy, services and unit files, stub services, and systemctl, curl, t3 and
 * `bun install` stubbed on the PATH. The APK and maps start served and recorded, so only the
 * units move unless a test changes android/ or the maps.
 */
function bob() {
  const home = mkdtempSync(join(tmpdir(), "t3ven-deploy-bob-"));
  const sh = (cwd: string, cmd: string) => {
    const r = Bun.spawnSync(["bash", "-c", cmd], { cwd, env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
    if (r.exitCode !== 0) throw new Error(`${cmd}: ${r.stderr}`);
    return r.stdout.toString();
  };
  const work = join(home, "work");
  const put = (path: string, body: string) => {
    mkdirSync(dirname(join(work, path)), { recursive: true });
    writeFileSync(join(work, path), body);
  };
  const real = join(import.meta.dir, "..");
  mkdirSync(join(work, "scripts", "lib"), { recursive: true });
  mkdirSync(join(work, "src", "config"), { recursive: true });
  sh(home, `cp -r ${real}/deploy ${work}/ && cp ${real}/scripts/deploy.sh ${real}/scripts/services.sh ${work}/scripts/ && cp ${real}/scripts/lib/deploy.ts ${real}/scripts/lib/health.ts ${work}/scripts/lib/ && cp ${real}/src/config/services.ts ${work}/src/config/`);
  put("ear/main.ts", "export {};\n");
  put("gateway/main.ts", `import "../tailnet/trust.ts";\n`);
  put("digest/main.ts", `import "../tailnet/trust.ts";\n`);
  put("scripts/notify-watch.ts", `#!/usr/bin/env bun\nimport "../tailnet/trust.ts";\n`);
  put("scripts/serve-dist.ts", `import "../tailnet/trust.ts";\n`);
  put("scripts/lexicon.ts", "export {};\n");
  put("tailnet/trust.ts", "export {};\n");
  put("android/Main.kt", "fun main() {}\n");
  put("docs/map/src/bob.json", "{}\n");
  put("package.json", "{}\n");
  sh(work, "git init -q -b main && git add -A && git commit -qm base && git clone -q --bare . ../remote.git && git remote add origin ../remote.git && git fetch -q && git branch -q -u origin/main");
  const checkout = join(home, "bob");
  sh(home, `git clone -q remote.git bob`);

  const bin = join(home, "bin");
  mkdirSync(bin);
  const stub = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  stub("systemctl", `echo "$*" >> "${home}/systemctl.log"; [ "$2" = is-active ] && [ -e "${home}/down-$4" ] && exit 3; exit 0`);
  stub("loginctl", "echo yes");
  stub("t3", "echo tok");
  // A service's status holds T3, unless a no-t3-<port> file says it lost it.
  stub("curl", `[[ "$*" == *%{http_code}* ]] && echo 401
[[ "$*" =~ :([0-9]+)/v1/status ]] || exit 0
if [ -e "${home}/no-t3-\${BASH_REMATCH[1]}" ]; then echo '{"t3":"offline","t3ForMs":40000,"t3Problem":{"kind":"unreachable","detail":"http://127.0.0.1:3773: ECONNREFUSED"}}'; else echo '{"t3":"live","t3ForMs":1000,"t3Problem":null}'; fi`);
  stub("bun", `[ "$1" = install ] && { echo "Checked 0 installs"; exit 0; }; exec ${process.execPath} "$@"`);
  const served = join(home, "served");
  const state = join(home, "state");
  const env = { PATH: `${bin}:${process.env.PATH}`, HOME: home, USER: "op", XDG_CONFIG_HOME: join(home, ".config"), XDG_STATE_HOME: join(home, ".state"), T3VEN_DEPLOY_STATE: state, T3VEN_SERVED: served, T3VEN_DEPLOY_WAIT: "2", T3VEN_DEPLOY_T3_WAIT: "2", T3_RUNTIME_FILE: join(home, "runtime.json") };
  writeFileSync(env.T3_RUNTIME_FILE, JSON.stringify({ origin: "http://127.0.0.1:3773" }));
  // The APK and the maps being served are the ones this commit builds.
  mkdirSync(join(served, "map"), { recursive: true });
  writeFileSync(join(served, "t3po.apk"), "apk");
  writeFileSync(join(served, "map", "maps.html"), "maps");
  mkdirSync(state, { recursive: true });
  const plan = Bun.spawnSync([process.execPath, "scripts/lib/deploy.ts", "HEAD"], { cwd: checkout }).stdout.toString();
  for (const line of plan.trim().split("\n")) if (/^(apk|maps) /.test(line)) writeFileSync(join(state, line.split(" ")[0]!), line.split(" ")[1]! + "\n");

  return {
    /** Lands a commit on the remote, as a merge on GitHub does. */
    merge(path: string, body: string) {
      put(path, body);
      sh(work, "git add -A && git commit -qm change && git push -q origin main");
    },
    deploy(...args: string[]) {
      writeFileSync(join(home, "systemctl.log"), "");
      const r = Bun.spawnSync(["bash", "scripts/deploy.sh", ...args], { cwd: checkout, env });
      const restarted = Bun.file(join(home, "systemctl.log")).text().then((log) => log.split("\n").find((l) => l.startsWith("--user restart"))?.replace("--user restart ", "").replace(/\.service/g, "").split(" ").sort() ?? []);
      return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString(), restarted };
    },
    down: (unit: string) => writeFileSync(join(home, `down-${unit}.service`), ""),
    /** The service on this port answers, but has lost T3. */
    noT3: (port: number) => writeFileSync(join(home, `no-t3-${port}`), ""),
    home,
  };
}

test("deploy restarts a unit only when what it runs changed, and says why for each", async () => {
  const b = bob();
  const first = b.deploy();
  expect(first.code).toBe(0);
  expect(await first.restarted).toEqual(["t3ven-digest", "t3ven-ear", "t3ven-gateway", "t3ven-notify", "t3ven-pocket"]);
  expect(first.out).toMatch(/t3ven-ear +restarted, no record of what it runs; active and answers/);
  expect(first.out).toMatch(/apk +skipped: android\/ unchanged since the served APK/);
  expect(first.out).toMatch(/maps +skipped: docs\/map\/src unchanged since the served maps/);
  expect(first.out).toMatch(/done +all 5 units active/);

  b.merge("tailnet/trust.ts", "export const changed = 1;\n");
  const second = b.deploy();
  expect(second.code).toBe(0);
  expect(second.out).toMatch(/pull +\w+ to \w+, 1 commits/);
  expect(await second.restarted).toEqual(["t3ven-digest", "t3ven-gateway", "t3ven-notify", "t3ven-pocket"]);
  expect(second.out).toMatch(/t3ven-ear +left running: unchanged; active and answers/);
  expect(second.out).toMatch(/t3ven-notify +restarted, its code or unit changed; active, answers and holds T3/);

  const third = b.deploy();
  expect(third.out).toMatch(/pull +already at/);
  expect(await third.restarted).toEqual([]);
  rmSync(b.home, { recursive: true, force: true });
}, 60_000);

test("a dry run changes nothing and says what a deploy would do, the APK and maps included", async () => {
  const b = bob();
  b.deploy();
  b.merge("android/Main.kt", "fun main() { }\n");
  b.merge("docs/map/src/bob.json", "{ }\n");
  b.merge("ear/main.ts", "export const changed = 1;\n");
  const dry = b.deploy("--dry-run");
  expect(dry.code).toBe(0);
  expect(dry.out).toMatch(/pull +would move \w+ to \w+, 3 commits/);
  expect(dry.out).toMatch(/t3ven-ear +would restart: its code or unit changed/);
  expect(dry.out).toMatch(/t3ven-notify +would leave running: unchanged/);
  expect(dry.out).toMatch(/apk +would rebuild and publish to .*t3po\.apk: android\/ changed/);
  expect(dry.out).toMatch(/maps +would rebuild and copy to .*map\/: docs\/map\/src changed/);
  expect(await dry.restarted).toEqual([]);
  expect(b.deploy("--dry-run").out).toMatch(/would move/);
  rmSync(b.home, { recursive: true, force: true });
}, 60_000);

test("when services.sh fails, no unit is called restarted or recorded, so the next run restarts them", async () => {
  const b = bob();
  writeFileSync(join(b.home, "bin", "t3"), "#!/usr/bin/env bash\nexit 1\n");
  const run = b.deploy();
  expect(run.code).not.toBe(0);
  expect(run.out).toMatch(/services +FAILED/);
  expect(run.out).toMatch(/t3ven-ear +not restarted: services\.sh failed; no record of what it runs/);
  expect(run.out).not.toMatch(/restarted, /);
  rmSync(b.home, { recursive: true, force: true });
}, 60_000);

test("a unit that is not active at the end fails the deploy and names it", async () => {
  const b = bob();
  b.down("t3ven-digest");
  const run = b.deploy();
  expect(run.code).not.toBe(0);
  expect(run.out).toMatch(/t3ven-digest +NOT active and answering after 2 s: journalctl --user -u t3ven-digest/);
  expect(run.out).toMatch(/done +not active: t3ven-digest/);
  rmSync(b.home, { recursive: true, force: true });
}, 60_000);

test("a service that answers but has no T3 fails the deploy, loudly, with why", async () => {
  const b = bob();
  b.noT3(8794);
  const run = b.deploy();
  expect(run.code).not.toBe(0);
  expect(run.out).toMatch(/t3ven-digest +restarted, no record of what it runs; active and answers, but HAS NO T3 after 2 s: answers; has NO T3 for 40 s: unreachable: http:\/\/127\.0\.0\.1:3773: ECONNREFUSED/);
  expect(run.out).toMatch(/t3ven-notify +restarted, no record of what it runs; active, answers and holds T3/);
  expect(run.out).toMatch(/done +UP WITH NO T3: t3ven-digest\. scripts\/services\.sh status says why/);
  rmSync(b.home, { recursive: true, force: true });
}, 60_000);

test("install takes T3's address out of an env file, and points every unit that talks to T3 at its runtime file", async () => {
  const b = bob();
  const config = join(b.home, ".config", "t3ven");
  mkdirSync(config, { recursive: true });
  for (const f of ["notify.env", "digest.env", "gateway.env"]) writeFileSync(join(config, f), "VITE_T3_ORIGIN=http://100.81.1.81:3773\nVITE_T3_TOKEN=tok\nT3VEN_HUB_TOKEN=hub\n");
  const run = b.deploy();
  expect(run.code).toBe(0);
  for (const f of ["notify.env", "digest.env", "gateway.env"]) expect(readFileSync(join(config, f), "utf8")).toBe("VITE_T3_TOKEN=tok\nT3VEN_HUB_TOKEN=hub\n");
  const units = join(b.home, ".config", "systemd", "user");
  for (const u of ["t3ven-notify", "t3ven-digest", "t3ven-gateway", "t3ven-pocket", "t3ven-lexicon"]) expect(readFileSync(join(units, `${u}.service`), "utf8")).toContain(`Environment=T3_RUNTIME_FILE=${join(b.home, "runtime.json")}`);
  rmSync(b.home, { recursive: true, force: true });
}, 60_000);
