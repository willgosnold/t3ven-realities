// What a journey is, and the hand it drives the simulator with. `scripts/verify.ts` runs them.
// A journey acts only as a user does: glasses gestures through the simulator, clicks and typing
// on the phone page by visible label, speech through the simulator's mic. It reads the glasses
// page the bridge was given, screenshots, the phone page's text, and the fake server's log.
import { spawn, type ChildProcess } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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
  /** Starts the ear and the simulator's mic. Only these journeys may hold in the simulator. */
  ear?: boolean;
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
}

type Shown = { id: number; name: string; capture: boolean } & ({ kind: "text"; text: string } | { kind: "list"; items: string[] });
export interface Painted {
  seq: number;
  call: string;
  containers: Shown[];
}

/** The glasses page as plain text: each container in id order, list rows one per line. */
export const pageText = (p: Painted | null) =>
  (p?.containers ?? []).map((c) => (c.kind === "text" ? c.text : c.items.join("\n"))).join("\n");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Driver {
  private shots = 0;
  private cursor = 0;
  private cursorAt = -1;
  private fakeFrom = 0;
  /** The paint history's length at the last gesture. */
  private pressedAt = 0;
  private readonly children: ChildProcess[] = [];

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
      await this.rig.input(action);
      await sleep(600);
    }
  }

  /** Scrolls the list on the glasses to the row matching `row` and taps it. */
  async choose(row: RegExp): Promise<void> {
    const list = this.list();
    const at = list.items.findIndex((i) => row.test(i));
    if (at < 0) throw new Error(`no row matches ${row}; the list holds: ${list.items.join(" / ")}`);
    this.note(`> choose ${row} (row ${at + 1} of ${list.items.length})`);
    this.syncCursor();
    const steps = at - this.cursor;
    await this.press(...Array<Input>(Math.abs(steps)).fill(steps > 0 ? "down" : "up"), "click");
  }

  /** The glasses screenshot, saved as NN-name.png in the evidence folder. */
  async shot(name: string): Promise<string> {
    return this.capture(name, "glasses");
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
