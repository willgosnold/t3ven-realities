#!/usr/bin/env bun
// Feature journeys: each one starts this checkout's simulator, or pocket in headless Chromium,
// against the fake T3 server, drives one feature as a user would, and leaves screenshots and a
// transcript. The skill that explains them is .agents/skills/verify-t3ven/SKILL.md.
//
//   bun scripts/verify.ts list
//   bun scripts/verify.ts doctor
//   bun scripts/verify.ts run <journey>... | all  [--out <dir>] [--menus list|text]
//   bun scripts/verify.ts md <dir or png>...
//   bun scripts/verify.ts down
//
// --menus paints menus that way instead of as the G2 profile says, so a journey proves either path.
// Evidence goes to .sim/evidence/<journey>/ unless --out names a folder (one journey only); a run
// and `down` leave it in place. `md` prints the Markdown that embeds committed, pushed shots in a
// PR body, pinned to the commit.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, relative, resolve } from "node:path";
import { earSecret } from "../ear/secret.ts";
import { JOURNEYS } from "./journeys/index.ts";
import { Driver, pageText, type Input, type Journey, type Painted, type Rig } from "./lib/journey.ts";
import { repoRoot } from "./lib/tag.ts";

const SIM_DIR = join(repoRoot, ".sim");
const POCKET_DIR = join(repoRoot, ".pocket");
const OWN = join(SIM_DIR, "verify.json");
const EVIDENCE = join(SIM_DIR, "evidence");
/** After the first paint, the simulator ignores input until a container captures events. */
const SETTLE_MS = 3000;

const [cmd = "list", ...rest] = process.argv.slice(2);
const option = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const positional = rest.filter((a, i) => !a.startsWith("--") && !["--out", "--menus"].includes(rest[i - 1] ?? ""));
const menus = option("menus");
if (menus !== undefined && menus !== "list" && menus !== "text") throw new Error("--menus is list or text");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function sim(...args: string[]) {
  return simEnv(process.env, ...args);
}
function pocket(...args: string[]) {
  const r = spawnSync("bun", [join(repoRoot, "scripts/pocket.ts"), ...args], { cwd: repoRoot, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`pocket.ts ${args[0]} failed: ${r.stderr.trim()}`);
  return r.stdout.trim();
}
function simEnv(env: NodeJS.ProcessEnv, ...args: string[]) {
  const r = spawnSync("bun", [join(repoRoot, "scripts/sim.ts"), ...args], { cwd: repoRoot, encoding: "utf8", env });
  if (r.status !== 0) throw new Error(`sim.ts ${args[0]} failed: ${r.stderr.trim()}`);
  return r.stdout.trim();
}

const freePort = () =>
  new Promise<number>((done, fail) => {
    const s = createServer();
    s.once("error", fail);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => done(port));
    });
  });

// ---------------------------------------------------------------- helpers this run started

interface Own {
  earPid?: number;
  earPort?: number;
  micPid?: number;
}
const readOwn = (): Own => (existsSync(OWN) ? (JSON.parse(readFileSync(OWN, "utf8")) as Own) : {});
const alivePid = (pid?: number) => {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

function detached(name: string, args: string[], env: NodeJS.ProcessEnv = process.env): number {
  const log = openSync(join(SIM_DIR, `${name}.log`), "w");
  const child = spawn("bun", args, { cwd: repoRoot, detached: true, stdio: ["ignore", log, log], env });
  child.unref();
  return child.pid!;
}

/** The journey ear's data: its own, never the deployed ear's recordings, lexicon or corrections. */
const EAR_DATA = join(SIM_DIR, "ear-data");

/**
 * The ear on a free port and the simulator's mic feeder, both owned by this checkout. The ear
 * knows the journey's lexicon, or none; it reads the file again whenever it changes.
 */
async function startEar(lexicon?: string): Promise<{ url: string; secret: string }> {
  mkdirSync(EAR_DATA, { recursive: true, mode: 0o700 });
  for (const f of ["lexicon-edits.json", "lexicon-sentences.json", "voice.json"]) rmSync(join(EAR_DATA, f), { force: true });
  if (lexicon) copyFileSync(join(repoRoot, lexicon), join(EAR_DATA, "lexicon.json"));
  else rmSync(join(EAR_DATA, "lexicon.json"), { force: true });
  const sentences = lexicon && join(repoRoot, lexicon.replace(/\.json$/, "-sentences.json"));
  if (sentences && existsSync(sentences)) copyFileSync(sentences, join(EAR_DATA, "lexicon-sentences.json"));
  const own = readOwn();
  if (!(alivePid(own.earPid) && own.earPort)) {
    const port = await freePort();
    // Its own settings file, so a journey that changes the models never touches the deployed ear's.
    process.env.EAR_SETTINGS = join(SIM_DIR, "ear-settings.json");
    rmSync(process.env.EAR_SETTINGS, { force: true });
    own.earPid = detached("ear", [join(repoRoot, "ear/main.ts"), "--port", String(port), "--silence-ms", "1000"], { ...process.env, EAR_DATA });
    own.earPort = port;
  }
  if (!alivePid(own.micPid)) own.micPid = detached("mic", [join(repoRoot, "scripts/ear-sim-mic.ts"), "serve"]);
  writeFileSync(OWN, JSON.stringify(own));
  const end = Date.now() + 120_000;
  const log = () => (existsSync(join(SIM_DIR, "ear.log")) ? readFileSync(join(SIM_DIR, "ear.log"), "utf8") : "");
  while (!log().includes("ear: listening") || !existsSync(join(SIM_DIR, "asound.conf"))) {
    if (Date.now() > end || !alivePid(own.earPid)) throw new Error(`the ear did not start; see .sim/ear.log:\n${log().slice(-600)}`);
    await sleep(250);
  }
  return { url: `ws://127.0.0.1:${own.earPort}`, secret: earSecret() };
}

function stopOwn() {
  const own = readOwn();
  for (const pid of [own.micPid, own.earPid]) {
    if (!alivePid(pid)) continue;
    try {
      process.kill(-pid!, "SIGTERM");
    } catch {
      process.kill(pid!, "SIGTERM");
    }
  }
  rmSync(OWN, { force: true });
}

// ---------------------------------------------------------------- rigs

/** The simulator, driven over its automation port. */
function simRig(simPort: number, canHold: boolean): Rig {
  return {
    async input(action) {
      const res = await fetch(`http://127.0.0.1:${simPort}/api/input`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
      if (!res.ok) throw new Error(`input ${action} failed: ${res.status}`);
    },
    async screenshot(which) {
      const res = await fetch(`http://127.0.0.1:${simPort}/api/screenshot/${which}`);
      if (!res.ok) throw new Error(`screenshot failed: ${res.status}`);
      return res.arrayBuffer();
    },
    fakeLog: join(SIM_DIR, "fake.log"),
    canHold,
  };
}

/**
 * Pocket's touch pad, driven by scripts/pocket.ts. Its hold is a press and a release in one, so
 * `long_press` holds 1.2 s and lets go, and `long_press_release` has nothing left to do.
 */
const POCKET_INPUT: Record<Input, string | null> = { click: "tap", double_click: "double", down: "next", up: "previous", long_press: "hold=1200", long_press_release: null };

function pocketRig(): Rig {
  return {
    async input(action) {
      const arg = POCKET_INPUT[action];
      if (arg) pocket("input", arg);
    },
    async screenshot(which) {
      const file = join(POCKET_DIR, "shot.png");
      pocket("shot", file, ...(which === "glasses" ? ["--hud"] : []));
      return readFileSync(file).buffer as ArrayBuffer;
    },
    fakeLog: join(POCKET_DIR, "fake.log"),
    canHold: true,
    evaluate: async (js) => pocket("eval", js),
    async type(text) {
      pocket("input", `type=${text}`);
    },
    async drag(legs) {
      pocket("input", `drag=${legs.join(",")}`);
    },
  };
}

/** Starts the journey's surface on the fake T3 and returns its rig. */
async function launch(journey: Journey, query: string): Promise<Rig> {
  if (journey.surface === "pocket") {
    pocket("up", "--fake", journey.scenario, "--path", journey.path ?? `/dev/pocket-journey.html?${query}`, ...(journey.ear ? ["--ear"] : []), ...(journey.ear && journey.lexicon ? ["--lexicon", journey.lexicon] : []), ...(journey.wav ? ["--wav", journey.wav] : []), ...(journey.tailnet ? ["--tailnet", journey.tailnet] : []), ...(journey.digest === "stub" ? ["--digest", "stub"] : []));
    return pocketRig();
  }
  let env: NodeJS.ProcessEnv = { ...process.env };
  if (journey.ear) {
    const ear = await startEar(journey.lexicon);
    env = { ...env, VITE_EAR_URL: ear.url, VITE_EAR_SECRET: ear.secret, ALSA_CONFIG_PATH: join(SIM_DIR, "asound.conf") };
  }
  const state = JSON.parse(simEnv(env, "up", "--fake", journey.scenario, "--speed", String(journey.speed ?? 1), ...(journey.digest ? ["--digest", journey.digest] : []), ...(journey.tailnet ? ["--tailnet", journey.tailnet] : []), "--path", `/dev/journey.html?${query}`)) as { simPort: number };
  return simRig(state.simPort, journey.ear === true);
}

// ---------------------------------------------------------------- one journey

async function runOne(name: string, out: string): Promise<{ ok: boolean; ms: number; error?: string }> {
  const journey = JOURNEYS[name];
  if (!journey) throw new Error(`no journey "${name}"; one of ${Object.keys(JOURNEYS).join(", ")}`);
  const started = Date.now();
  const glasses: { page: Painted | null; rebuilds: number; history: Painted[] } = { page: null, rebuilds: 0, history: [] };
  const jobs: { id: number; op: string; arg: Record<string, string> }[] = [];
  const waiting = new Map<number, (r: { ok: boolean; value: string }) => void>();
  let nextId = 0;
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    idleTimeout: 30,
    async fetch(req) {
      const url = new URL(req.url);
      const cors = { "access-control-allow-origin": "*" };
      if (url.pathname === "/paint") {
        const p = (await req.json()) as Painted;
        if (!glasses.page || p.seq > glasses.page.seq) glasses.page = p;
        if (p.call !== "textContainerUpgrade") glasses.rebuilds++;
        glasses.history.push(p);
        mkdirSync(out, { recursive: true });
        appendFileSync(join(out, "paints.txt"), `${((Date.now() - started) / 1000).toFixed(1)}s ${p.call}: ${pageText(p).split("\n").map((l) => l.trimEnd()).filter(Boolean).join(" / ")}\n`);
        return new Response("ok", { headers: cors });
      }
      if (url.pathname === "/done") {
        waiting.get(Number(url.searchParams.get("id")))?.((await req.json()) as { ok: boolean; value: string });
        return new Response("ok", { headers: cors });
      }
      if (url.pathname === "/next") {
        for (let i = 0; i < 100 && !jobs.length && !req.signal.aborted; i++) await sleep(100);
        // A page that reloaded while it waited is gone: its job waits for the new page's hand.
        return Response.json((!req.signal.aborted && jobs.shift()) || {}, { headers: cors });
      }
      return new Response("not found", { status: 404, headers: cors });
    },
  });
  const phoneOp = (op: string, arg: Record<string, string>) =>
    new Promise<string>((done, fail) => {
      const id = ++nextId;
      const timer = setTimeout(() => fail(new Error(`the phone page did not run "${op}" in 10 s`)), 10_000);
      waiting.set(id, (r) => {
        clearTimeout(timer);
        if (r.ok) done(r.value);
        else fail(new Error(r.value));
      });
      jobs.push({ id, op, arg });
    });

  rmSync(out, { recursive: true, force: true });
  let driver: Driver | null = null;
  const onPocket = journey.surface === "pocket";
  try {
    sim("down");
    pocket("down");
    const query = [`ctl=${server.port}`, journey.query, menus && `menus=${menus}`].filter(Boolean).join("&");
    const rig = await launch(journey, query);
    const end = Date.now() + 30_000;
    // A page of its own, such as the ear's recorder, reports no paints.
    while (!journey.path && !glasses.page?.containers.some((c) => c.capture)) {
      if (Date.now() > end) throw new Error(`the app never painted a page that takes input; run \`bun scripts/${onPocket ? "pocket" : "sim"}.ts console\``);
      await sleep(100);
    }
    await sleep(SETTLE_MS);
    driver = new Driver(rig, out, glasses, phoneOp);
    driver.note(`journey ${name}: ${onPocket ? "pocket" : "simulator"}, feature ${journey.feature}, fake scenario ${journey.scenario}${journey.speed ? ` at speed ${journey.speed}` : ""}${journey.query ? `, ?${journey.query}` : ""}${menus ? `, menus as ${menus}` : ""}, ready in ${((Date.now() - started) / 1000).toFixed(0)} s`);
    await journey.run(driver);
    driver.note("PASS");
    return { ok: true, ms: Date.now() - started };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    try {
      await driver?.shot("failure");
    } catch {}
    driver?.note(`FAIL: ${error}`);
    if (!driver) {
      mkdirSync(out, { recursive: true });
      writeFileSync(join(out, "transcript.txt"), `FAIL before the first step: ${error}\nscreen:\n${pageText(glasses.page)}\n`);
    }
    return { ok: false, ms: Date.now() - started, error };
  } finally {
    const consoleArgs = onPocket ? ["scripts/pocket.ts", "console"] : ["scripts/sim.ts", "console", "--all"];
    const logs = spawnSync("bun", [join(repoRoot, consoleArgs[0]!), ...consoleArgs.slice(1)], { cwd: repoRoot, encoding: "utf8" }).stdout ?? "";
    if (existsSync(out)) writeFileSync(join(out, "console.txt"), logs);
    const fakeLog = join(onPocket ? POCKET_DIR : SIM_DIR, "fake.log");
    if (existsSync(fakeLog) && existsSync(out)) writeFileSync(join(out, "server.txt"), readFileSync(fakeLog));
    driver?.stopHelpers();
    if (onPocket) pocket("down");
    else sim("down");
    void server.stop(true);
  }
}

async function run() {
  const names = positional.includes("all") ? Object.keys(JOURNEYS) : positional;
  if (!names.length) throw new Error("usage: verify.ts run <journey>... | all [--out <dir>]");
  const out = option("out");
  if (out && names.length > 1) throw new Error("--out takes one journey");
  let failed = 0;
  console.log("| Journey | Result | Time | Evidence | Failure |\n|---|---|---|---|---|");
  try {
    for (const name of names) {
      const dir = out ? resolve(repoRoot, out) : join(EVIDENCE, name);
      console.error(`running ${name}...`);
      const r = await runOne(name, dir);
      if (!r.ok) failed++;
      const row = `| ${name} | ${r.ok ? "pass" : "FAIL"} | ${(r.ms / 1000).toFixed(0)} s | ${relative(repoRoot, dir)} | ${r.error?.split("\n")[0] ?? ""} |`;
      console.log(row);
    }
  } finally {
    stopOwn();
  }
  process.exitCode = failed ? 1 : 0;
}

// ---------------------------------------------------------------- doctor, list, md, down

async function doctor() {
  const say = (ok: boolean | null, what: string) => console.log(`${ok === null ? "  -  " : ok ? "  ok " : "  NO "} ${what}`);
  const bin = join(repoRoot, "node_modules/.bin/evenhub-simulator");
  say(existsSync(bin), `simulator installed (${relative(repoRoot, bin)}); if not: bun install --ignore-scripts`);
  const display = Boolean(process.env.WAYLAND_DISPLAY || process.env.DISPLAY);
  say(display || spawnSync("which", ["xvfb-run"]).status === 0, display ? "a display, so sim.ts hides the window on a headless monitor" : "xvfb-run for a machine with no display");
  const stateFile = join(SIM_DIR, "state.json");
  const state = existsSync(stateFile) ? (JSON.parse(readFileSync(stateFile, "utf8")) as { simPort: number; vitePort: number; url: string; fake?: string; filter: string | null }) : null;
  if (!state) say(null, "no simulator up for this checkout (verify.ts run starts its own)");
  else {
    const ping = await fetch(`http://127.0.0.1:${state.simPort}/api/ping`).then((r) => r.ok, () => false);
    say(ping, `simulator on port ${state.simPort} answers`);
    const page = await fetch(state.url).then((r) => r.ok, () => false);
    say(page, `vite serves ${state.url}`);
    say(state.fake ? true : state.filter !== null, state.fake ? `against the fake T3 (${state.fake})` : state.filter !== null ? `live T3, fenced to titles starting "${state.filter}"` : "live T3 with NO title filter (--all): read-only, send no input");
  }
  const own = readOwn();
  say(null, own.earPid ? `ear pid ${own.earPid} ${alivePid(own.earPid) ? "running" : "gone"}, mic feeder pid ${own.micPid} ${alivePid(own.micPid) ? "running" : "gone"}` : "no ear or mic feeder started by verify.ts");
  const models = join(process.env.HOME ?? "", ".cache/t3ven-ear");
  say(existsSync(join(models, "silero_vad_v5.onnx")), `ear models in ${models} (else the first ear journey downloads 570 MB)`);
  say(existsSync(join(repoRoot, ".env.local")), ".env.local present (only live runs and the demo tag need it)");
  say(null, `evidence folder ${relative(repoRoot, EVIDENCE)}: ${existsSync(EVIDENCE) ? readdirSync(EVIDENCE).join(", ") || "empty" : "none yet"}`);
}

function list() {
  for (const [name, j] of Object.entries(JOURNEYS)) {
    console.log(`${name.padEnd(14)} feature ${j.feature}.md, ${j.surface ?? "simulator"}, fake ${j.scenario}${j.query ? `, ?${j.query}` : ""}${j.ear ? ", ear" : ""}`);
  }
}

function md() {
  if (!positional.length) throw new Error("usage: verify.ts md <dir or png>...");
  const git = (...a: string[]) => spawnSync("git", a, { cwd: repoRoot, encoding: "utf8" });
  const sha = git("rev-parse", "HEAD").stdout.trim();
  const remote = git("remote", "get-url", "origin").stdout.trim();
  const repo = /github\.com[:/](.+?)(\.git)?$/.exec(remote)?.[1];
  if (!repo) throw new Error(`origin ${remote} is not a GitHub remote`);
  const files = positional.flatMap((p) => {
    const abs = resolve(repoRoot, p);
    return statSync(abs).isDirectory() ? readdirSync(abs).filter((f) => f.endsWith(".png")).sort().map((f) => join(abs, f)) : [abs];
  });
  const problems: string[] = [];
  if (!git("branch", "-r", "--contains", sha).stdout.trim()) problems.push(`HEAD ${sha.slice(0, 7)} is not pushed; push first or the images 404`);
  const lines = files.map((f) => {
    const rel = relative(repoRoot, f);
    if (git("ls-files", "--error-unmatch", rel).status !== 0) problems.push(`${rel} is not committed`);
    else if (git("diff", "--quiet", "HEAD", "--", rel).status !== 0) problems.push(`${rel} changed since HEAD`);
    const alt = rel.split("/").pop()!.replace(/^\d+-/, "").replace(/\.png$/, "").replace(/-/g, " ");
    return `![${alt}](https://raw.githubusercontent.com/${repo}/${sha}/${rel})`;
  });
  console.log(lines.join("\n"));
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exitCode = 1;
  }
}

const commands: Record<string, () => unknown> = {
  doctor,
  down: () => (stopOwn(), sim("down"), pocket("down")),
  list,
  md,
  run,
};
const command = commands[cmd];
if (!command) throw new Error(`unknown command "${cmd}"; one of ${Object.keys(commands).join(", ")}`);
await command();
