#!/usr/bin/env bun
// Per-checkout simulator harness. Each checkout gets its own vite + Even Hub simulator on free
// ports, so parallel worktrees never collide. The simulator never shows on a desktop: on Hyprland
// its windows open on an invisible headless monitor, and on a machine with no display it runs
// under Xvfb. State lives in .sim/ (gitignored).
//
//   bun scripts/sim.ts up [--all] [--visible] [--path /labs/x.html] [--fake <scenario> [--speed 2] [--digest stub|down] [--tailnet <login>]]
//   bun scripts/sim.ts input click double_click sleep=2000 up down long_press long_press_release
//   bun scripts/sim.ts shot docs/shots/feature/01-name.png [--webview]
//   bun scripts/sim.ts console [--all]
//   bun scripts/sim.ts status | down
//
// By default the HUD only shows threads whose title starts with this checkout's demo tag
// (see scripts/lib/tag.ts), so simulated taps cannot reach real threads. --all lifts that.
// --fake runs the app against scripts/fake-t3.ts instead of the live server, with no filter.
// --speed stretches the fake's script: 2 makes every scripted wait twice as long.
// --digest stub runs the digest service on the fake with its deterministic stub model, and points
// the app at it; --digest down points the app at a port where nothing answers.
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { demoTag, repoRoot } from "./lib/tag.ts";

interface State {
  vitePort: number;
  simPort: number;
  vitePid: number;
  simPid: number;
  url: string;
  filter: string | null;
  consoleCursor: number;
  fakePid?: number;
  fake?: string;
  digestPid?: number;
}

const dir = join(repoRoot, ".sim");
const stateFile = join(dir, "state.json");
const INPUTS = new Set(["up", "down", "click", "double_click", "long_press", "long_press_release", "context_menu"]);
const [cmd = "status", ...rest] = process.argv.slice(2);
const flag = (name: string) => rest.includes(`--${name}`);
const option = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const positional = rest.filter((a, i) => !a.startsWith("--") && !["--path", "--gap", "--fake", "--speed", "--digest"].includes(rest[i - 1] ?? ""));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const readState = (): State | null => (existsSync(stateFile) ? (JSON.parse(readFileSync(stateFile, "utf8")) as State) : null);
const writeState = (s: State) => writeFileSync(stateFile, JSON.stringify(s, null, 2));
const api = (s: State, path: string, init?: RequestInit) => fetch(`http://127.0.0.1:${s.simPort}/api${path}`, init);
const alive = async (s: State) => api(s, "/ping").then((r) => r.ok, () => false);

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });

async function waitFor(what: string, check: () => Promise<boolean>, timeoutMs = 30_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await check()) return;
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${what}; see ${dir}/*.log`);
}

function detached(name: string, command: string, args: string[], env: Record<string, string | undefined>): number {
  const log = openSync(join(dir, `${name}.log`), "w");
  const child = spawn(command, args, { cwd: repoRoot, env, detached: true, stdio: ["ignore", log, log] });
  child.unref();
  return child.pid!;
}

/** Sends simulator windows to an invisible Hyprland monitor. Returns false when that is not possible. */
function hideOnHeadlessMonitor(): boolean {
  const hypr = (...args: string[]) => spawnSync("hyprctl", args, { encoding: "utf8" });
  const monitor = () => {
    const out = hypr("monitors", "-j");
    if (out.status !== 0) return null;
    return (JSON.parse(out.stdout) as { name: string; activeWorkspace: { id: number } }[]).find((m) => m.name === "t3ven-sim") ?? null;
  };
  if (hypr("version").status !== 0) return false;
  if (!monitor()) hypr("output", "create", "headless", "t3ven-sim");
  for (let i = 0; i < 10 && !monitor(); i++) spawnSync("sleep", ["0.2"]);
  const m = monitor();
  if (!m) return false;
  const rule = `hl.window_rule({ name = 't3ven-sim', enabled = true, match = { class = '^evenhub-simulator$' }, workspace = '${m.activeWorkspace.id} silent', no_initial_focus = true })`;
  return hypr("eval", rule).status === 0;
}

function kill(pid: number) {
  try {
    process.kill(-pid, "SIGTERM");
  } catch {}
}

async function up() {
  const existing = readState();
  if (existing && (await alive(existing))) return console.log(JSON.stringify(existing));
  if (existing) down();
  mkdirSync(dir, { recursive: true });
  const fake = option("fake");
  if (!fake && !existsSync(join(repoRoot, ".env.local"))) throw new Error("missing .env.local; run scripts/dev-env.sh");

  const [vitePort, simPort] = [await freePort(), await freePort()];
  const filter = flag("all") || fake ? null : demoTag();
  const url = `http://127.0.0.1:${vitePort}${option("path") ?? "/"}`;
  let env: Record<string, string | undefined> = { ...process.env, VITE_T3_TITLE_FILTER: filter ?? "" };
  let fakePid: number | undefined;
  if (fake) {
    const fakePort = await freePort();
    const tailnet = option("tailnet");
    // The machines the fake links to: none until a journey writes the file (scripts/journeys/machines.ts).
    rmSync(join(dir, "links.json"), { force: true });
    // Other Serve mounts beside T3: none until a journey writes the file (scripts/journeys/services.ts).
    rmSync(join(dir, "serve.json"), { force: true });
    rmSync(join(dir, "digest.url"), { force: true });
    fakePid = detached("fake", "bun", [join(repoRoot, "scripts/fake-t3.ts"), fake, "--port", String(fakePort), "--speed", option("speed") ?? "1", "--links", join(dir, "links.json"), "--digest", join(dir, "digest.url"), "--serve", join(dir, "serve.json"), ...(tailnet ? ["--tailnet", tailnet] : [])], process.env);
    const origin = `http://127.0.0.1:${fakePort}`;
    await waitFor("fake T3", () => fetch(`${origin}/api/projects`).then((r) => r.ok, () => false));
    // The fake prints its address only once its scenario is set up. It answers requests sooner, and
    // an app that connects then holds whichever card happened to stop first.
    await waitFor("fake T3's scenario", async () => readFileSync(join(dir, "fake.log"), "utf8").includes("fake T3 ("));
    env = { ...env, VITE_T3_ORIGIN: origin, VITE_T3_TOKEN: "fake" };
  }
  let digestPid: number | undefined;
  const digest = option("digest");
  if (fake && digest === "stub") {
    const port = await freePort();
    const denv = { ...process.env, VITE_T3_ORIGIN: env.VITE_T3_ORIGIN, VITE_T3_TOKEN: "fake", T3VEN_HUB_TOKEN: "fake", T3VEN_MACHINES_REFRESH_MS: "3000", T3VEN_DIGEST_ALL: "1", DIGEST_STUB_MS: "3000", DIGEST_SETTINGS: join(dir, "digest.json") };
    // A fresh service: the fake's threads and runs repeat across runs, so a kept digest would land at once.
    for (const f of ["digest.json", "digests.json", "digest-machines.json"]) rmSync(join(dir, f), { force: true });
    digestPid = detached("digest", "bun", [join(repoRoot, "digest/main.ts"), "--stub", "--port", String(port)], denv);
    await waitFor("digest", () => fetch(`http://127.0.0.1:${port}/v1/status`).then((r) => r.ok, () => false));
    writeFileSync(join(dir, "digest.url"), `http://127.0.0.1:${port}`);
    env = { ...env, VITE_DIGEST_URL: `http://127.0.0.1:${port}` };
  } else if (digest === "down") env = { ...env, VITE_DIGEST_URL: `http://127.0.0.1:${await freePort()}` };
  const vitePid = detached("vite", "bun", ["x", "vite", "--host", "127.0.0.1", "--port", String(vitePort), "--strictPort"], env);
  await waitFor("vite", () => fetch(url).then((r) => r.ok, () => false));

  const sim = [join(repoRoot, "node_modules/.bin/evenhub-simulator"), url, "--automation-port", String(simPort)];
  const hasDisplay = Boolean(process.env.WAYLAND_DISPLAY || process.env.DISPLAY);
  const hidden = flag("visible") || !hasDisplay ? false : hideOnHeadlessMonitor();
  if (!hasDisplay) sim.unshift("xvfb-run", "-a", "-s", "-screen 0 1280x800x24");
  else if (!flag("visible") && !hidden) console.error("note: no headless monitor; simulator windows will open on the desktop");
  const simPid = detached("sim", sim[0]!, sim.slice(1), env);
  const state: State = { vitePort, simPort, vitePid, simPid, url, filter, consoleCursor: 0, ...(fake ? { fake, fakePid } : {}), ...(digestPid ? { digestPid } : {}) };
  writeState(state);
  await waitFor("simulator", () => alive(state));
  console.log(JSON.stringify(state));
}

function down() {
  const s = readState();
  if (!s) return;
  kill(s.simPid);
  kill(s.vitePid);
  if (s.fakePid) kill(s.fakePid);
  if (s.digestPid) kill(s.digestPid);
  rmSync(stateFile, { force: true });
}

function need(): State {
  const s = readState();
  if (!s) throw new Error("simulator is not up; run: bun scripts/sim.ts up");
  return s;
}

async function input() {
  const s = need();
  const gap = Number(option("gap") ?? 1200);
  for (const action of positional) {
    if (action.startsWith("sleep=")) {
      await sleep(Number(action.slice(6)));
      continue;
    }
    if (!INPUTS.has(action)) throw new Error(`unknown input "${action}"; one of ${[...INPUTS].join(", ")} or sleep=<ms>`);
    const res = await api(s, "/input", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
    if (!res.ok) throw new Error(`input ${action} failed: ${res.status}`);
    await sleep(gap);
  }
}

async function shot() {
  const s = need();
  const out = positional[0];
  if (!out) throw new Error("usage: sim.ts shot <file.png> [--webview]");
  const res = await api(s, `/screenshot/${flag("webview") ? "webview" : "glasses"}`);
  if (!res.ok) throw new Error(`screenshot failed: ${res.status}`);
  const file = resolve(repoRoot, out);
  mkdirSync(dirname(file), { recursive: true });
  await Bun.write(file, await res.arrayBuffer());
  console.log(out);
}

async function consoleLog() {
  const s = need();
  const since = flag("all") ? 0 : s.consoleCursor;
  const res = await api(s, `/console?since_id=${since}`);
  const { entries } = (await res.json()) as { entries: { id: number; level: string; message: string }[] };
  for (const e of entries) {
    if (/ShadowTimers|\[vite\]|Flutter Bridge intercepted/.test(e.message) && !flag("all")) continue;
    console.log(`${e.level.padEnd(5)} ${e.message}`);
  }
  const last = entries.at(-1)?.id;
  if (last !== undefined) writeState({ ...s, consoleCursor: last });
}

const commands: Record<string, () => unknown> = {
  up,
  down,
  input,
  shot,
  console: consoleLog,
  status: async () => {
    const s = readState();
    console.log(JSON.stringify(s && (await alive(s)) ? s : null));
  },
};

const run = commands[cmd];
if (!run) throw new Error(`unknown command "${cmd}"; one of ${Object.keys(commands).join(", ")}`);
await run();
