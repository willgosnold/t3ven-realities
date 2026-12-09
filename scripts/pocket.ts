#!/usr/bin/env bun
// Per-checkout pocket harness: vite, and headless Chromium at phone size driven over the DevTools
// protocol, so pocket is proved in a real browser with no new dependency. State lives in .pocket/
// (gitignored). Chromium's headless shell comes from Playwright's cache (~/.cache/ms-playwright) or $CHROME.
//
//   bun scripts/pocket.ts up [--fake <scenario> [--tailnet <login>] [--digest stub]] [--ear [--lexicon <file>]] [--wav <file>] [--size 412x915] [--path /pocket.html | @ear/record]
//   bun scripts/pocket.ts input tap double next previous drag=-190 drag=-110,82 hold=1500 talk=3000 type="words" key=Enter sleep=500
//   bun scripts/pocket.ts shot docs/shots/pocket/01-now.png [--hud]
//   bun scripts/pocket.ts console | eval '<js>' | status | down
//   bun scripts/pocket.ts icons            # public/pocket/icon.svg -> icon-192.png, icon-512.png
//
// Like sim.ts, the HUD shows only this checkout's demo-tag threads unless --fake runs it against
// scripts/fake-t3.ts. --ear starts a local ear (ear/main.ts) and points the app at it; --lexicon
// starts that ear fresh with a lexicon, such as the invented one in ear/fixtures, and the
// operator's sentences in <name>-sentences.json beside it if there is one: no edits, no
// recordings, nothing learned from a voice yet. --wav makes
// Chromium's fake mic play that file once, from the moment the app opens the mic.
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { demoTag, repoRoot } from "./lib/tag.ts";

interface State {
  url: string;
  cdpPort: number;
  pids: number[];
  logCursor: number;
  /** The ear --ear started, and the secret it takes. */
  ear?: { origin: string; secret: string };
  /** Vite, which serves the app's pages: a journey on the ear's own page can go on to the phone page. */
  vite?: string;
}

const dir = join(repoRoot, ".pocket");
const stateFile = join(dir, "state.json");
const [cmd = "status", ...rest] = process.argv.slice(2);
const flag = (name: string) => rest.includes(`--${name}`);
const option = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const positional = rest.filter((a, i) => !a.startsWith("--") && !(rest[i - 1] ?? "").startsWith("--"));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const readState = (): State | null => (existsSync(stateFile) ? (JSON.parse(readFileSync(stateFile, "utf8")) as State) : null);

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });

async function waitFor(what: string, check: () => Promise<boolean>, timeoutMs = 60_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await check().catch(() => false)) return;
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${what}; see ${dir}/*.log`);
}

function detached(name: string, command: string, args: string[], env: Record<string, string | undefined> = process.env): number {
  const log = openSync(join(dir, `${name}.log`), "w");
  const child = spawn(command, args, { cwd: repoRoot, env, detached: true, stdio: ["ignore", log, log] });
  child.unref();
  return child.pid!;
}

/** Ubuntu's AppArmor blocks Chromium's sandbox for unprivileged users. The harness loads only this checkout's pages. */
const HEADLESS = ["--no-sandbox", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check"];

/** The headless shell sizes the viewport exactly as asked; full Chromium in headless mode clamps it. */
function chrome(): string {
  if (process.env.CHROME) return process.env.CHROME;
  const cache = join(homedir(), ".cache", "ms-playwright");
  const found = (existsSync(cache) ? readdirSync(cache) : []).filter((d) => /^chromium_headless_shell-\d+$/.test(d)).sort().at(-1);
  const bin = found && join(cache, found, "chrome-headless-shell-linux64", "chrome-headless-shell");
  if (!bin || !existsSync(bin)) throw new Error("no Chromium: set CHROME or run bunx playwright install chromium-headless-shell");
  return bin;
}

/** One DevTools session on the page. */
async function page(s: State) {
  const targets = (await (await fetch(`http://127.0.0.1:${s.cdpPort}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
  const target = targets.find((t) => t.type === "page");
  if (!target) throw new Error("no page in Chromium");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => ((ws.onopen = ok), (ws.onerror = fail)));
  let id = 0;
  const pending = new Map<number, (v: { result?: unknown; error?: { message: string } }) => void>();
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data));
    if (m.id) pending.get(m.id)?.(m);
  };
  const send = async <T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}): Promise<T> => {
    const m = await new Promise<{ result?: unknown; error?: { message: string } }>((r) => {
      pending.set(++id, r);
      ws.send(JSON.stringify({ id, method, params }));
    });
    if (m.error) throw new Error(`${method}: ${m.error.message}`);
    return m.result as T;
  };
  const evaluate = async <T>(expression: string): Promise<T> => {
    const r = await send<{ result: { value: T }; exceptionDetails?: { text: string } }>("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(`eval: ${r.exceptionDetails.text}`);
    return r.result.value;
  };
  const center = (selector: string) =>
    evaluate<{ x: number; y: number }>(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const mouse = (type: string, x: number, y: number) =>
    send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, pointerType: "mouse" });
  return { send, evaluate, center, mouse, close: () => ws.close() };
}

async function up() {
  const existing = readState();
  if (existing && (await fetch(`http://127.0.0.1:${existing.cdpPort}/json/version`).then((r) => r.ok, () => false))) return console.log(JSON.stringify(existing));
  if (existing) down();
  mkdirSync(dir, { recursive: true });
  const fake = option("fake");
  if (!fake && !existsSync(join(repoRoot, ".env.local"))) throw new Error("missing .env.local; run scripts/dev-env.sh");
  // Every process is on record the moment it starts, so `down` cleans up after a failed `up` too.
  const pids: number[] = [];
  const spawned = (pid: number) => {
    pids.push(pid);
    writeFileSync(stateFile, JSON.stringify({ url: "", cdpPort: 0, pids, logCursor: 0 }, null, 2));
  };
  let env: Record<string, string | undefined> = { ...process.env, VITE_T3_TITLE_FILTER: fake ? "" : demoTag() };
  if (fake) {
    const port = await freePort();
    const tailnet = option("tailnet");
    // The machines the fake links to: none until a journey writes the file (scripts/journeys/machines.ts).
    rmSync(join(dir, "links.json"), { force: true });
    // Other Serve mounts beside T3: none until a journey writes the file (scripts/journeys/services.ts).
    rmSync(join(dir, "serve.json"), { force: true });
    rmSync(join(dir, "digest.url"), { force: true });
    spawned(detached("fake", "bun", [join(repoRoot, "scripts/fake-t3.ts"), fake, "--port", String(port), "--links", join(dir, "links.json"), "--digest", join(dir, "digest.url"), "--serve", join(dir, "serve.json"), ...(tailnet ? ["--tailnet", tailnet] : [])]));
    const origin = `http://127.0.0.1:${port}`;
    await waitFor("fake T3", () => fetch(`${origin}/api/projects`).then((r) => r.ok));
    env = { ...env, VITE_T3_ORIGIN: origin, VITE_T3_TOKEN: "fake" };
    // The digest service on the fake with its stub model, and every machine the fake links to, as sim.ts runs it.
    if (option("digest") === "stub") {
      const dport = await freePort();
      for (const f of ["digest.json", "digests.json", "digest-machines.json"]) rmSync(join(dir, f), { force: true });
      spawned(detached("digest", "bun", [join(repoRoot, "digest/main.ts"), "--stub", "--port", String(dport)], { ...process.env, VITE_T3_ORIGIN: origin, VITE_T3_TOKEN: "fake", T3VEN_HUB_TOKEN: "fake", T3VEN_MACHINES_REFRESH_MS: "3000", T3VEN_DIGEST_ALL: "1", DIGEST_STUB_MS: "3000", DIGEST_SETTINGS: join(dir, "digest.json") }));
      await waitFor("digest", () => fetch(`http://127.0.0.1:${dport}/v1/status`).then((r) => r.ok, () => false));
      writeFileSync(join(dir, "digest.url"), `http://127.0.0.1:${dport}`);
      env = { ...env, VITE_DIGEST_URL: `http://127.0.0.1:${dport}` };
    }
  }
  let ear: State["ear"];
  if (flag("ear")) {
    const port = await freePort();
    const secret = crypto.randomUUID();
    // Its recordings go to .pocket/, never to the operator's corpus.
    const data = join(dir, "ear-data");
    const lexicon = option("lexicon");
    if (lexicon) {
      mkdirSync(data, { recursive: true, mode: 0o700 });
      copyFileSync(resolve(repoRoot, lexicon), join(data, "lexicon.json"));
      for (const f of ["lexicon-edits.json", "lexicon-sentences.json", "voice.json", "corpus"]) rmSync(join(data, f), { recursive: true, force: true });
      // The operator's own sentences for the round, when the fixture has them: <name>-sentences.json beside it.
      const own = resolve(repoRoot, lexicon.replace(/\.json$/, "-sentences.json"));
      if (existsSync(own)) copyFileSync(own, join(data, "lexicon-sentences.json"));
    }
    spawned(detached("ear", "bun", [join(repoRoot, "ear/main.ts"), "--port", String(port)], { ...process.env, EAR_SECRET: secret, EAR_DATA: data }));
    await waitFor("the ear", () => fetch(`http://127.0.0.1:${port}/`).then((r) => r.ok), 120_000);
    env = { ...env, VITE_EAR_URL: `ws://127.0.0.1:${port}`, VITE_EAR_SECRET: secret };
    ear = { origin: `http://127.0.0.1:${port}`, secret };
  }
  const vitePort = await freePort();
  // Vite allows one dev server per project unless told otherwise; this one runs beside sim.ts's.
  spawned(detached("vite", "bun", ["x", "vite", "--host", "127.0.0.1", "--port", String(vitePort), "--strictPort", "--bypass-lock"], env));
  // `@ear/<path>` is a page the ear serves itself, such as its recorder.
  const path = option("path") ?? "/pocket.html";
  if (path.startsWith("@ear/") && !ear) throw new Error(`${path} needs --ear`);
  const url = path.startsWith("@ear/") ? `${ear!.origin}/${path.slice(5)}` : `http://127.0.0.1:${vitePort}${path}`;
  await waitFor("vite", () => fetch(`http://127.0.0.1:${vitePort}/pocket.html`).then((r) => r.ok));
  await waitFor("the page", () => fetch(url).then((r) => r.ok));

  const cdpPort = await freePort();
  const [w, h] = (option("size") ?? "412x915").split("x").map(Number);
  const wav = option("wav");
  const args = [
    ...HEADLESS, `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${join(dir, "profile")}`, `--window-size=${w},${h}`,
    "--force-device-scale-factor=2", "--enable-logging=stderr",
    "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required",
    ...(wav ? [`--use-file-for-fake-audio-capture=${resolve(wav)}%noloop`] : []),
    url,
  ];
  spawned(detached("chrome", chrome(), args));
  const state: State = { url, cdpPort, pids, logCursor: 0, vite: `http://127.0.0.1:${vitePort}`, ...(ear && { ear }) };
  writeFileSync(stateFile, JSON.stringify(state, null, 2));
  await waitFor("Chromium", () => fetch(`http://127.0.0.1:${cdpPort}/json/list`).then((r) => r.ok));
  // Vite's first dependency pass can take half a minute. The phone page mounts once the app runs;
  // a page of the ear's has no phone page, only a body.
  const ready = path.startsWith("@ear/") ? `document.body.childElementCount > 0` : `!!document.querySelector("#phone .top")`;
  await waitFor("the page", async () => {
    const p = await page(state);
    try {
      return await p.evaluate<boolean>(ready);
    } finally {
      p.close();
    }
  }, 120_000);
  console.log(JSON.stringify(state));
}

function down() {
  const s = readState();
  if (!s) return;
  for (const pid of s.pids.reverse()) {
    try {
      process.kill(-pid, "SIGTERM");
    } catch {}
  }
  rmSync(stateFile, { force: true });
  rmSync(join(dir, "profile"), { recursive: true, force: true });
}

/** A short swipe: past the pad's `swipePx`, short of its first `stepPx`, so it is one step. */
const SWIPE_PX = 72;

function need(): State {
  const s = readState();
  if (!s) throw new Error("pocket is not up; run: bun scripts/pocket.ts up");
  return s;
}

async function input() {
  const p = await page(need());
  try {
    for (const action of positional) {
      const [name, arg = ""] = action.split(/=(.*)/s);
      if (name === "sleep") {
        await sleep(Number(arg));
        continue;
      }
      const pad = await p.center("#pad");
      const press = async (at: { x: number; y: number }, ms: number) => {
        await p.mouse("mousePressed", at.x, at.y);
        await sleep(ms);
        await p.mouse("mouseReleased", at.x, at.y);
      };
      const swipe = async (dy: number) => {
        await p.mouse("mousePressed", pad.x, pad.y - dy / 2);
        for (let i = 1; i <= 6; i++) await p.mouse("mouseMoved", pad.x, pad.y - dy / 2 + (dy * i) / 6);
        await p.mouse("mouseReleased", pad.x, pad.y + dy / 2);
      };
      /** One press from the pad's middle through `legs`, each a travel in px, up negative: a drag that steps as it goes. */
      const drag = async (legs: number[]) => {
        let y = pad.y;
        await p.mouse("mousePressed", pad.x, y);
        for (const leg of legs) {
          const moves = Math.ceil(Math.abs(leg) / 12);
          for (let i = 1; i <= moves; i++) await p.mouse("mouseMoved", pad.x, y + (leg * i) / moves);
          y += leg;
          await sleep(120);
        }
        await p.mouse("mouseReleased", pad.x, y);
      };
      if (name === "tap") await press(pad, 60);
      else if (name === "double") {
        await press(pad, 50);
        await sleep(80);
        await press(pad, 50);
      } else if (name === "next") await swipe(-SWIPE_PX);
      else if (name === "previous") await swipe(SWIPE_PX);
      else if (name === "drag") await drag(arg.split(",").map(Number));
      else if (name === "hold") await press(pad, Number(arg || 1500));
      else if (name === "talk") await press(await p.center("#talk"), Number(arg || 3000));
      else if (name === "key") {
        for (const type of ["keyDown", "keyUp"]) await p.send("Input.dispatchKeyEvent", { type, key: arg, code: arg === " " ? "Space" : arg, windowsVirtualKeyCode: { Enter: 13, Escape: 27, ArrowUp: 38, ArrowDown: 40, " ": 32 }[arg] ?? 0 });
      } else if (name === "type") {
        const field = await p.center("#words");
        await press(field, 30);
        await p.send("Input.insertText", { text: arg });
        await sleep(200);
        await press(await p.center(".say .send"), 30);
      } else throw new Error(`unknown input "${action}"`);
      await sleep(500);
    }
  } finally {
    p.close();
  }
}

async function shot() {
  const out = positional[0];
  if (!out) throw new Error("usage: pocket.ts shot <file.png> [--hud]");
  const p = await page(need());
  try {
    const data = flag("hud")
      ? (await p.evaluate<string>(`document.getElementById("screen").toDataURL("image/png")`)).split(",")[1]!
      : (await p.send<{ data: string }>("Page.captureScreenshot", { format: "png" })).data;
    const file = resolve(repoRoot, out);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(data, "base64"));
    console.log(out);
  } finally {
    p.close();
  }
}

function consoleLog() {
  const s = need();
  const lines = readFileSync(join(dir, "chrome.log"), "utf8").split("\n");
  for (const l of lines.slice(s.logCursor)) {
    const m = /CONSOLE\(\d+\)\] "(.*)", source/.exec(l) ?? /:CONSOLE:\d+\] "(.*)", source/.exec(l);
    if (m) console.log(m[1]);
  }
  writeFileSync(stateFile, JSON.stringify({ ...s, logCursor: lines.length - 1 }, null, 2));
}

async function evaluate() {
  const p = await page(need());
  try {
    console.log(JSON.stringify(await p.evaluate(positional[0] ?? "document.title")));
  } finally {
    p.close();
  }
}

/** The home screen icons, drawn by Chromium from one SVG. */
function icons() {
  const svg = join(repoRoot, "public", "pocket", "icon.svg");
  for (const size of [192, 512]) {
    const out = join(repoRoot, "public", "pocket", `icon-${size}.png`);
    const html = join(dir, `icon-${size}.html`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(html, `<style>html,body{margin:0;background:#000}</style><img src="file://${svg}" width="${size}" height="${size}">`);
    const r = spawnSync(chrome(), [...HEADLESS, `--window-size=${size},${size}`, "--force-device-scale-factor=1", `--screenshot=${out}`, `file://${html}`], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(r.stderr);
    console.log(out.slice(repoRoot.length + 1));
  }
}

/** Simulator and pocket shots of the same screens, one row per screen: pair <out.png> <name>=<sim.png>,<pocket.png> ... */
function pair() {
  const [out, ...rows] = positional;
  if (!out || !rows.length) throw new Error("usage: pocket.ts pair <out.png> <name>=<sim.png>,<pocket.png> ...");
  const img = (f: string) => `<img src="file://${resolve(f)}">`;
  const body = rows
    .map((r) => {
      const [name, files = ""] = r.split("=");
      const [sim = "", pocket = ""] = files.split(",");
      return `<div class="name">${name}</div>${img(sim)}${img(pocket)}`;
    })
    .join("");
  const html = join(dir, "pair.html");
  mkdirSync(dir, { recursive: true });
  writeFileSync(html, `<style>
    body{margin:0;padding:16px;background:#000;color:#8d978f;font:14px system-ui,sans-serif}
    main{display:grid;grid-template-columns:90px 576px 576px;gap:12px 16px;align-items:center}
    img{width:576px;height:288px;border:1px solid #1b2b20;background:#000;box-sizing:content-box}
    .head{color:#e9eeea}</style>
    <main><div></div><div class="head">Simulator 0.9.5 (Even surface)</div><div class="head">Pocket (headless Chromium)</div>${body}</main>`);
  const [w, h] = [32 + 90 + 2 * 578 + 32, 32 + 30 + rows.length * 302];
  const r = spawnSync(chrome(), [...HEADLESS, "--allow-file-access-from-files", `--window-size=${w},${h}`, "--force-device-scale-factor=1", `--screenshot=${resolve(out)}`, `file://${html}`], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  console.log(out);
}

const commands: Record<string, () => unknown> = {
  pair,
  up,
  down,
  input,
  shot,
  console: consoleLog,
  eval: evaluate,
  icons,
  status: async () => {
    const s = readState();
    console.log(JSON.stringify(s && (await fetch(`http://127.0.0.1:${s.cdpPort}/json/version`).then((r) => r.ok, () => false)) ? s : null));
  },
};

const run = commands[cmd];
if (!run) throw new Error(`unknown command "${cmd}"; one of ${Object.keys(commands).join(", ")}`);
await run();
