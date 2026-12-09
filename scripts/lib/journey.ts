// What a journey is, and the hand it drives the simulator with. `scripts/verify.ts` runs them.
// A journey acts only as a user does: glasses gestures through the simulator, clicks and typing
// on the phone page by visible label, speech through the simulator's mic. It reads the glasses
// page the bridge was given, screenshots, the phone page's text, and the fake server's log.
import { spawn, type ChildProcess } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { repoRoot } from "./tag.ts";

export interface Journey {
  /** The feature file in .agents/skills/verify-t3ven/features/ this journey proves. */
  feature: string;
  /** Where it runs: the Even Hub simulator (the default), or pocket in headless Chromium. */
  surface?: "pocket" | "simulator";
  /** The fake-t3.ts scenario the simulator runs against. */
  scenario: string;
  /** Stretches the fake's script, for a journey that needs a thread to stop later. */
  speed?: number;
  /** Extra query for the app page, such as `dev=0` to start unpaired. */
  query?: string;
  /** The digest service: its stub model on the fake, or an address where nothing answers. Absent: the default beside the fake, which has none. */
  digest?: "stub" | "down";
  /** A stand-in for Tailscale Serve: the fake T3's session route sees every request from this login. */
  tailnet?: string;
  /** Starts the ear and the simulator's mic. Only these journeys may hold in the simulator. */
  ear?: boolean;
  /** The lexicon the ear knows, a file in the repo, such as an invented one in ear/fixtures. */
  lexicon?: string;
  /**
   * Pocket only: the page to open instead of the journey page, such as `@ear/record`, the page the
   * ear serves. It has no hand, so the journey reads and clicks it with `j.evaluate`.
   */
  path?: string;
  /** Pocket only: a WAV that Chromium's fake mic plays once, from when the page opens the mic. */
  wav?: string;
  run(j: Driver): Promise<void>;
}

export type Input = "up" | "down" | "click" | "double_click" | "long_press" | "long_press_release";

/** What a journey drives: the simulator, or pocket. The runner in scripts/verify.ts makes one. */
export interface Rig {
  /** One glasses gesture. */
  input(action: Input): Promise<void>;
  /** A PNG of the glasses, or pocket's HUD; or of the phone page, or pocket's whole screen. */
  screenshot(which: "glasses" | "webview"): Promise<ArrayBuffer>;
  /** The fake T3's log. */
  fakeLog: string;
  /** Whether a hold is safe: the simulator hangs for good on one without its mic feeder. */
  canHold: boolean;
  /** Pocket only: runs `js` in the page and returns its value as JSON. */
  evaluate?(js: string): Promise<string>;
  /** Pocket only: types `text` into the words field and taps Send, as the operator types. */
  type?(text: string): Promise<void>;
  /** Pocket only: one press on the pad dragged through `legs`, each a travel in px, up negative. */
  drag?(legs: number[]): Promise<void>;
}

/**
 * The glasses filmed: what showed when, and every gesture's time, in ms from the film's start.
 * `frames[i]` holds from its `ms` until the next one; a frame that repeats the one before is
 * not kept. `scripts/demo-overlay.ts` makes a clip of it.
 */
export interface Film {
  fps: number;
  frames: { ms: number; file: string }[];
  gestures: { ms: number; action: Input }[];
  marks: { ms: number; name: string }[];
  ms: number;
}

type Shown = { id: number; name: string; capture: boolean } & ({ kind: "text"; text: string } | { kind: "list"; items: string[] });
export interface Painted {
  seq: number;
  call: string;
  containers: Shown[];
}

/**
 * A menu painted as text (src/hud/page.ts): the last block of the body's lines, every one marked
 * with the cursor `> ` or indented to line up with it, and one marked.
 */
export function textMenu(text: string): { rows: string[]; cursor: number; start: number } | null {
  const lines = text.split("\n");
  const start = lines.lastIndexOf("") + 1;
  const block = lines.slice(start);
  if (!block.every((l) => /^(> | {3})\S/.test(l)) || block.filter((l) => l.startsWith("> ")).length !== 1) return null;
  return { rows: block.map((l) => l.slice(l.startsWith("> ") ? 2 : 3)), cursor: block.findIndex((l) => l.startsWith("> ")), start };
}

/** A text body with its menu's rows plain, one per line, as a list shows them. */
const plain = (text: string) => {
  const m = textMenu(text);
  return m ? [...text.split("\n").slice(0, m.start), ...m.rows].join("\n") : text;
};

/**
 * The glasses page as plain text: each container in id order, menu rows one per line whether
 * they paint as a list or as text, so one assertion holds on both paths.
 */
export const pageText = (p: Painted | null) =>
  (p?.containers ?? []).map((c) => (c.kind === "text" ? (c.capture ? plain(c.text) : c.text) : c.items.join("\n"))).join("\n");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Driver {
  private shots = 0;
  private cursor = 0;
  private cursorAt = -1;
  private fakeFrom = 0;
  /** The paint history's length at the last gesture. */
  private pressedAt = 0;
  private readonly children: ChildProcess[] = [];
  private readonly named = new Map<string, ChildProcess>();
  private filming: { film: Film; t0: number } | null = null;

  constructor(
    private readonly rig: Rig,
    private readonly out: string,
    private readonly glasses: { page: Painted | null; rebuilds: number; history: Painted[] },
    private readonly phoneOp: (op: string, arg: Record<string, string>) => Promise<string>,
  ) {
    mkdirSync(out, { recursive: true });
    writeFileSync(this.transcript, "");
  }

  private get transcript() {
    return join(this.out, "transcript.txt");
  }

  /** A line in the transcript, which keeps every action and the screen it led to. */
  note(line: string) {
    appendFileSync(this.transcript, `${line}\n`);
  }

  /** The text on the glasses now. */
  screen(): string {
    return pageText(this.glasses.page);
  }

  /** Waits until the glasses show text matching `re`, and returns that text. */
  async see(re: RegExp, ms = 15_000): Promise<string> {
    const end = Date.now() + ms;
    while (!re.test(this.screen())) {
      if (Date.now() > end) throw new Error(`glasses never showed ${re} in ${ms} ms; they show: ${flat(this.screen())}`);
      await sleep(100);
    }
    this.note(`= ${re}\n${indent(this.screen())}`);
    return this.screen();
  }

  /** Waits until some page painted since the last gesture matched `re`: a notice that lasts 3 s. */
  async saw(re: RegExp, ms = 5_000): Promise<void> {
    const end = Date.now() + ms;
    while (!this.glasses.history.slice(this.pressedAt).some((p) => re.test(pageText(p)))) {
      if (Date.now() > end) throw new Error(`no page since the last gesture showed ${re}; now: ${flat(this.screen())}`);
      await sleep(100);
    }
    this.note(`= since the last gesture: ${re}`);
  }

  /** The text of every page painted since the last gesture, in order. */
  glassesHistorySince(): string[] {
    return this.glasses.history.slice(this.pressedAt).map(pageText);
  }

  /** Waits until the glasses stop showing `re`. */
  async gone(re: RegExp, ms = 15_000): Promise<void> {
    const end = Date.now() + ms;
    while (re.test(this.screen())) {
      if (Date.now() > end) throw new Error(`glasses still show ${re} after ${ms} ms: ${flat(this.screen())}`);
      await sleep(100);
    }
    this.note(`= not ${re}\n${indent(this.screen())}`);
  }

  /** Waits until the glasses show something other than they do now, with no input. */
  async changes(ms = 15_000): Promise<string> {
    const before = this.screen();
    const end = Date.now() + ms;
    while (this.screen() === before) {
      if (Date.now() > end) throw new Error(`the glasses did not change in ${ms} ms: ${flat(before)}`);
      await sleep(100);
    }
    this.note(`= changed on its own\n${indent(this.screen())}`);
    return this.screen();
  }

  /** Gestures on the temple, in order, `gap` ms apart. */
  async press(...inputs: Input[]): Promise<void> {
    for (const action of inputs) {
      if (action === "long_press" && !this.rig.canHold) throw new Error("only an ear journey may hold: without the mic feeder a hold hangs the simulator for good");
      this.trackCursor(action);
      this.pressedAt = this.glasses.history.length;
      this.note(`> ${action}`);
      if (this.filming) this.filming.film.gestures.push({ ms: performance.now() - this.filming.t0, action });
      await this.rig.input(action);
      await sleep(600);
    }
  }

  /**
   * One swipe as the glasses may send it: `count` scroll events `gapMs` apart, the burst other
   * apps report from a long swipe (`SETTLE` in src/surface/profile.ts). `press` waits 600 ms
   * between inputs, so it cannot.
   */
  async burst(action: "up" | "down", count: number, gapMs: number): Promise<void> {
    this.note(`> ${action} x${count}, ${gapMs} ms apart`);
    this.pressedAt = this.glasses.history.length;
    const t0 = performance.now();
    for (let i = 0; i < count; i++) {
      await sleep(Math.max(0, t0 + i * gapMs - performance.now()));
      this.trackCursor(action);
      if (this.filming) this.filming.film.gestures.push({ ms: performance.now() - this.filming.t0, action });
      await this.rig.input(action);
    }
    await sleep(600);
  }

  /** Scrolls the menu on the glasses to the row matching `row` and taps it, as a list or as text. */
  async choose(row: RegExp): Promise<void> {
    if (!this.listShown()) return this.chooseText(row);
    const list = this.list();
    const at = list.items.findIndex((i) => row.test(i));
    if (at < 0) throw new Error(`no row matches ${row}; the list holds: ${list.items.join(" / ")}`);
    this.note(`> choose ${row} (row ${at + 1} of ${list.items.length})`);
    this.syncCursor();
    const steps = at - this.cursor;
    await this.press(...Array<Input>(Math.abs(steps)).fill(steps > 0 ? "down" : "up"), "click");
  }

  /** The row under a text menu's cursor, or null when no menu painted as text is on the glasses. */
  cursorRow(): string | null {
    const m = textMenu(this.capturedText());
    return m ? m.rows[m.cursor]! : null;
  }

  /** Page rebuilds since the app started: the slow call that text menus avoid. */
  rebuilds(): number {
    return this.glasses.rebuilds;
  }

  /** The glasses screenshot, saved as NN-name.png in the evidence folder. */
  async shot(name: string): Promise<string> {
    return this.capture(name, "glasses");
  }

  /**
   * Films the glasses into `film/` in the evidence folder: a screenshot every 1/`fps` s, each kept
   * with the time it was taken, until the returned stop writes `film.json`.
   */
  film(fps = 30): () => Promise<Film> {
    const dir = join(this.out, "film");
    mkdirSync(dir, { recursive: true });
    const film: Film = { fps, frames: [], gestures: [], marks: [], ms: 0 };
    const t0 = performance.now();
    this.filming = { film, t0 };
    let last = 0n;
    let on = true;
    const loop = (async () => {
      for (let i = 0; on; i++) {
        const png = new Uint8Array(await this.rig.screenshot("glasses"));
        const ms = performance.now() - t0;
        const hash = BigInt(Bun.hash(png));
        if (hash !== last) {
          const file = `${String(film.frames.length).padStart(5, "0")}.png`;
          await Bun.write(join(dir, file), png);
          film.frames.push({ ms, file });
          last = hash;
        }
        await sleep(Math.max(0, ((i + 1) * 1000) / fps - (performance.now() - t0)));
      }
    })();
    this.note(`# filming the glasses at ${fps} fps into ${dir.slice(repoRoot.length + 1)}`);
    return async () => {
      on = false;
      await loop;
      film.ms = performance.now() - t0;
      this.filming = null;
      writeFileSync(join(this.out, "film.json"), JSON.stringify(film, null, 1));
      this.note(`# film: ${(film.ms / 1000).toFixed(1)} s, ${film.frames.length} distinct frames, ${film.gestures.length} gestures`);
      return film;
    };
  }

  /** A named moment in the film, such as the card arriving. */
  mark(name: string) {
    if (!this.filming) throw new Error("mark needs a film running");
    this.filming.film.marks.push({ ms: performance.now() - this.filming.t0, name });
    this.note(`# mark ${name}`);
  }

  /** The phone page screenshot. */
  async phoneShot(name: string): Promise<string> {
    return this.capture(name, "webview");
  }

  /** Clicks the phone page's button or control that says `name`. */
  async tapPhone(name: string): Promise<void> {
    this.note(`> phone: tap "${name}"`);
    await this.phoneOp("click", { name });
  }

  /** Types into, or picks from, the phone page's field labelled `label`. */
  async fillPhone(label: string, value: string): Promise<void> {
    this.note(`> phone: "${label}" = "${label.match(/code|secret/i) ? "***" : value}"`);
    await this.phoneOp("fill", { label, value });
  }

  /** Scrolls the phone page until the section, row or field that starts with `name` is at the top. */
  async revealPhone(name: string): Promise<void> {
    this.note(`> phone: scroll to "${name}"`);
    await this.phoneOp("reveal", { name });
  }

  /** Flips the phone page's switch labelled `label`. */
  async togglePhone(label: string): Promise<void> {
    this.note(`> phone: toggle "${label}"`);
    await this.phoneOp("toggle", { label });
  }

  /** Runs `js` in a pocket page that has no hand, such as the ear's recorder, and returns its JSON value. */
  async evaluate(js: string, what: string): Promise<string> {
    if (!this.rig.evaluate) throw new Error("evaluate needs a pocket journey");
    this.note(`> page: ${what}`);
    return this.rig.evaluate(js);
  }

  /** Types words into pocket's field and taps Send: the operator's own words, on the confirm page. */
  async type(text: string): Promise<void> {
    if (!this.rig.type) throw new Error("typing needs a pocket journey");
    this.note(`> type "${text}", Send`);
    this.pressedAt = this.glasses.history.length;
    await this.rig.type(text);
  }

  /** One press on pocket's pad, dragged through `legs` px (up negative, which is next) before it lets go. */
  async drag(...legs: number[]): Promise<void> {
    if (!this.rig.drag) throw new Error("a drag needs a pocket journey");
    this.note(`> drag ${legs.join(", ")} px`);
    this.pressedAt = this.glasses.history.length;
    await this.rig.drag(legs);
    await sleep(600);
  }

  /** Loads the app's page again, as a wake after the phone killed it does: a cold start. */
  async reload(): Promise<void> {
    this.note("> reload the page: cold start");
    const before = this.glasses.history.length;
    this.pressedAt = before;
    await this.phoneOp("reload", {});
    // The reloaded page builds its page anew; until then the glasses still show the old one.
    const end = Date.now() + 20_000;
    while (!this.glasses.history.slice(before).some((p) => p.call !== "textContainerUpgrade")) {
      if (Date.now() > end) throw new Error("the page never painted again after the reload");
      await sleep(100);
    }
  }

  /** Waits until the phone page's text matches `re`, and returns it. */
  async seePhone(re: RegExp, ms = 15_000): Promise<string> {
    const end = Date.now() + ms;
    for (;;) {
      const text = await this.phoneOp("text", {});
      if (re.test(text)) {
        this.note(`= phone ${re}`);
        return text;
      }
      if (Date.now() > end) throw new Error(`phone page never showed ${re}; it shows: ${flat(text)}`);
      await sleep(250);
    }
  }

  /** Waits for a `[fake-t3]` log line matching `re`, written since the last match. The side effect. */
  async server(re: RegExp, ms = 10_000): Promise<string> {
    const end = Date.now() + ms;
    const log = this.rig.fakeLog;
    for (;;) {
      const lines = existsSync(log) ? readFileSync(log, "utf8").split("\n") : [];
      const at = lines.findIndex((l, i) => i >= this.fakeFrom && re.test(l));
      if (at >= 0) {
        this.fakeFrom = at + 1;
        this.note(`= server: ${lines[at]}`);
        return lines[at]!;
      }
      if (Date.now() > end) throw new Error(`the fake server never logged ${re}; its last lines:\n${lines.slice(-8).join("\n")}`);
      await sleep(200);
    }
  }

  /** Waits `ms` and fails if the fake logged a line matching `re` since the last match: an effect that must not happen. */
  async never(re: RegExp, ms = 3_000): Promise<void> {
    await sleep(ms);
    const log = this.rig.fakeLog;
    const lines = existsSync(log) ? readFileSync(log, "utf8").split("\n").slice(this.fakeFrom) : [];
    const hit = lines.find((l) => re.test(l));
    if (hit) throw new Error(`the fake server logged ${hit}`);
    this.note(`= server never logged ${re}`);
  }

  /** Plays a WAV into the simulator's mic. */
  say(wav: string) {
    if (!this.rig.canHold) throw new Error("say needs an ear journey");
    this.note(`> mic: ${wav}`);
    writeFileSync(join(repoRoot, ".sim/mic.play"), join(repoRoot, wav));
  }

  /** The fake server's origin, for a helper that talks to it as the app does. */
  fakeOrigin(): string {
    const origin = /on (http:\/\/127\.0\.0\.1:\d+)/.exec(readFileSync(this.rig.fakeLog, "utf8"))?.[1];
    if (!origin) throw new Error(`the fake server has not said its origin in ${this.rig.fakeLog}`);
    return origin;
  }

  /** Starts a helper process for this journey, logging to .sim/<name>.log. The runner stops it. */
  background(name: string, args: string[], env: Record<string, string>): void {
    const log = openSync(join(repoRoot, `.sim/${name}.log`), "w");
    const child = spawn("bun", args, { cwd: repoRoot, env: { ...process.env, ...env }, stdio: ["ignore", log, log] });
    this.note(`> start ${name}: bun ${args.join(" ")}`);
    this.children.push(child);
    this.named.set(name, child);
  }

  /** Stops one helper, as a laptop shut for the night stops answering, and waits until it has. */
  async stop(name: string): Promise<void> {
    const child = this.named.get(name);
    if (!child || child.exitCode !== null) throw new Error(`no helper ${name} is running`);
    const exited = new Promise((r) => child.once("exit", r));
    child.kill("SIGTERM");
    await exited;
    this.note(`> stop ${name}`);
  }

  /** The file the fake T3 lists its linked machines from (scripts/fake-t3.ts, --links). */
  linksFile(): string {
    return join(dirname(this.rig.fakeLog), "links.json");
  }

  /** The file of other Tailscale Serve mounts beside the fake T3 (scripts/fake-t3.ts, --serve). */
  serveFile(): string {
    return join(dirname(this.rig.fakeLog), "serve.json");
  }

  /** Stops every helper this journey started. */
  stopHelpers() {
    for (const c of this.children.splice(0)) c.kill("SIGTERM");
  }

  /** Waits until `.sim/<name>.log` has a line matching `re`. */
  async logged(name: string, re: RegExp, ms = 15_000): Promise<string> {
    const end = Date.now() + ms;
    const file = join(repoRoot, `.sim/${name}.log`);
    for (;;) {
      const line = (existsSync(file) ? readFileSync(file, "utf8") : "").split("\n").find((l) => re.test(l));
      if (line) {
        this.note(`= ${name}: ${line}`);
        return line;
      }
      if (Date.now() > end) throw new Error(`${name} never logged ${re}; see .sim/${name}.log`);
      await sleep(200);
    }
  }

  wait(ms: number) {
    this.note(`> wait ${ms} ms`);
    return sleep(ms);
  }

  /** A text menu: swipe the cursor until it is on the row, watching it move, then tap. */
  private async chooseText(row: RegExp): Promise<void> {
    let dir: Input = "down";
    let was = "";
    for (let i = 0; i < 30; i++) {
      const m = textMenu(this.capturedText());
      if (!m) throw new Error(`the glasses show no menu: ${flat(this.screen())}`);
      if (row.test(m.rows[m.cursor]!)) {
        this.note(`> choose ${row} (row ${m.cursor + 1} of the ${m.rows.length} shown, as text)`);
        return this.press("click");
      }
      const at = m.rows.findIndex((r) => row.test(r));
      if (at >= 0) dir = at > m.cursor ? "down" : "up";
      else if (`${m.cursor} ${m.rows}` === was) dir = dir === "down" ? "up" : "down";
      was = `${m.cursor} ${m.rows}`;
      await this.press(dir);
    }
    throw new Error(`no row matches ${row}; the menu shows: ${flat(this.screen())}`);
  }

  private capturedText(): string {
    const c = this.glasses.page?.containers.find((c) => c.capture);
    return c?.kind === "text" ? c.text : "";
  }

  private listShown(): boolean {
    return Boolean(this.glasses.page?.containers.some((c) => c.kind === "list" && c.capture));
  }

  private list() {
    const list = this.glasses.page?.containers.find((c) => c.kind === "list" && c.capture);
    if (!list || list.kind !== "list") throw new Error(`the glasses show no list: ${flat(this.screen())}`);
    return list;
  }

  /** The firmware moves a list's selection and resets it on a rebuild; the app is never told. */
  private syncCursor() {
    if (this.glasses.rebuilds !== this.cursorAt) this.cursor = 0;
    this.cursorAt = this.glasses.rebuilds;
  }

  private trackCursor(action: Input) {
    const list = this.glasses.page?.containers.find((c) => c.kind === "list" && c.capture);
    if (!list || list.kind !== "list") return;
    this.syncCursor();
    if (action === "down") this.cursor = Math.min(this.cursor + 1, list.items.length - 1);
    if (action === "up") this.cursor = Math.max(this.cursor - 1, 0);
  }

  private async capture(name: string, which: "glasses" | "webview") {
    const png = await this.rig.screenshot(which);
    const file = join(this.out, `${String(++this.shots).padStart(2, "0")}-${name}.png`);
    await Bun.write(file, png);
    this.note(`# shot ${file.slice(repoRoot.length + 1)}${which === "glasses" ? `\n${indent(this.screen())}` : " (phone)"}`);
    return file;
  }
}

/** A screen on one line, for an error message. */
const flat = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean).join(" / ").slice(0, 240);
const indent = (text: string) => text.split("\n").map((l) => `    ${l}`).join("\n");
