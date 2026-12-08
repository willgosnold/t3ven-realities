#!/usr/bin/env bun
// How often does Now rebuild? Records the shell stream read-only, then replays it
// through the real update, view, layout and patch, painting as src/app/start.ts does (data at
// most every 300 ms) and ticking the clock every 10 s while a screen wants it, as the clock
// driver does. Counts what each paint would send.
//
//   bun scripts/measure-home.ts record /tmp/shell.jsonl 1200   # 20 minutes of the live server
//   bun scripts/measure-home.ts replay /tmp/shell.jsonl [--why] [--paint-ms 300] [--rest 30]
//
// --why prints what changed at each rebuild. --paint-ms tries another data paint interval.
// --rest sets the phone's "Rest after" in seconds and runs rest's timer as its driver does.
// Without it the glasses never rest, as before rest existed.
// --menus list|text paints menus that way (default: the G2 profile's, text while rebuilds count as slow).
// --session plays the operator's gestures over the replay, one errand every 30 s: open and close
// menus, move through them, snooze and think better of it, send a quick reply, watch Working.
// Gestures go through pocket's model of the glasses (src/surface/pocket/shown.ts), so a scroll on
// a list moves the firmware's highlight and costs no bridge call, as on the glasses. Words sent are
// effects the replay never runs.
//
// The recording holds real thread titles. Keep it out of git.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { connectT3 } from "../src/t3/client.ts";
import type { ShellItem } from "../src/t3/types.ts";
import { update, view } from "../src/hud/loop.ts";
import { patch, type Container } from "../src/hud/page.ts";
import { effectKey, initialState, INPUT_MSGS, top, type Effect, type Msg } from "../src/hud/state.ts";
import { G2, menusOf, withMenus, type Menus } from "../src/surface/profile.ts";
import { press, show, type Shown } from "../src/surface/pocket/shown.ts";
import type { PadGesture } from "../src/surface/pocket/pad.ts";

const FLAGS = ["--paint-ms", "--rest", "--menus"];
const [mode, file, secs] = process.argv.slice(2).filter((a, i, all) => !a.startsWith("--") && !FLAGS.includes(all[i - 1]!));
const why = process.argv.includes("--why");
const flag = (name: string) => (process.argv.indexOf(name) > 0 ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const DATA_PAINT_MS = Number(flag("--paint-ms") ?? 300);
const REST_S = flag("--rest");
const MENUS = (flag("--menus") ?? menusOf(G2)) as Menus;
const PROFILE = withMenus(G2, MENUS);
const SESSION = process.argv.includes("--session");
if (!file || (mode !== "record" && mode !== "replay")) throw new Error("usage: measure-home.ts record <file> <secs> | replay <file>");

if (mode === "record") {
  writeFileSync(file, "");
  const client = connectT3({
    origin: process.env.VITE_T3_ORIGIN!,
    token: process.env.VITE_T3_TOKEN!,
    onStatus() {},
    onShellItems: (items) => appendFileSync(file, JSON.stringify({ at: Date.now(), items }) + "\n"),
  });
  await new Promise((r) => setTimeout(r, Number(secs ?? 600) * 1000));
  client.close();
  process.exit(0);
}

const frames = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { at: number; items: ShellItem[] });
const start = frames[0]!.at;
const end = frames.at(-1)!.at;

// Virtual time: shell frames at their recorded times, wakes when asked, paints 300 ms apart.
/**
 * `tick` marks a clock tick of the clock want numbered `tick`; a cancelled want's ticks are dropped.
 * `timer` marks a rest timer's msg, dropped when the kernel cancelled that timer first.
 */
type Event = { at: number; msg: Msg; tick?: number; timer?: string };
const timers = new Set<string>();
const CLOCK_MS = 10_000;
let clockWant = 0;
let clockOn = false;
const queue: Event[] = frames.map((f) => ({ at: f.at, msg: { type: "t3.shell", items: f.items } }));
let state = initialState();
let paintAt: number | null = null;
let paintedAt = -Infinity;
let onGlasses: Container[] | null = null;
/** What the glasses show, with a list's highlight, as pocket models the firmware. */
let shown: Shown | null = null;
const counts = { rebuild: 0, upgrade: 0, none: 0 };
/** Bridge calls: a rebuild is one, an upgrade one per text container it changes. */
let calls = 0;
let gestures = 0;
let sent = 0;
const rebuildTimes: number[] = [];
/** Time spent with the glasses at rest, and when the current rest began. */
let darkMs = 0;
let darkSince: number | null = null;
let peeks = 0;

const schedule = (e: Effect, now: number) => {
  if (e.type === "clock") {
    clockOn = true;
    queue.push({ at: now, msg: { type: "clock", now }, tick: ++clockWant });
  }
  if (e.type === "cancel" && e.effect.type === "clock") clockOn = false;
  if (e.type === "rest.timer") {
    timers.add(effectKey(e));
    queue.push({ at: now + e.ms, msg: { type: "rest.due", id: e.id }, timer: effectKey(e) });
  }
  if (e.type === "cancel") timers.delete(effectKey(e.effect));
  if (e.type === "notice.expire") queue.push({ at: now + e.ms, msg: { type: "notice.clear", id: e.id } });
  if (e.type === "say") sent++;
};
const rowsOf = (cs: Container[] | null) => (cs?.find((c) => c.kind === "list") as { items: string[] } | undefined)?.items ?? [];
/** The kind of change, without titles: rows added or dropped, a reorder, or a label that changed in place. */
function reason(prev: Container[] | null, next: Container[]): string {
  const kinds = (cs: Container[] | null) => cs?.map((c) => `${c.name}:${c.kind}`).join(",") ?? "nothing";
  if (kinds(prev) !== kinds(next)) return `${kinds(prev)} -> ${kinds(next)}`;
  const a = rowsOf(prev);
  const b = rowsOf(next);
  if (a.length !== b.length) return `rows ${a.length} -> ${b.length}`;
  const glyphs = (rows: string[]) => rows.map((r) => r.slice(0, 1)).join("");
  if (glyphs(a) !== glyphs(b)) return `classes ${JSON.stringify(glyphs(a))} -> ${JSON.stringify(glyphs(b))}`;
  const moved = a.filter((r, i) => r !== b[i]);
  const sameSet = [...a].sort().join() === [...b].sort().join();
  if (sameSet) return `reorder of ${moved.length} rows`;
  return `${moved.length} labels changed: ${moved.map((r, i) => `${r.replace(/^(.).*?(\s+\S+)?$/, "$1..$2")} -> ${b[a.indexOf(r)]?.replace(/^(.).*?(\s+\S+)?$/, "$1..$2")}`).join(", ")}`;
}
const paint = (now: number) => {
  shown = show(shown, view(state), PROFILE);
  const next = shown.boxes;
  const p = patch(onGlasses, next);
  counts[p.kind]++;
  calls += p.kind === "rebuild" ? 1 : p.kind === "upgrade" ? p.texts.length : 0;
  if (p.kind === "rebuild") {
    rebuildTimes.push(now);
    if (why) console.log(`${((now - start) / 1000).toFixed(0)}s ${reason(onGlasses, next)}`);
  }
  onGlasses = next;
  paintedAt = now;
  paintAt = null;
};
const dispatch = (msg: Msg, now: number) => {
  const was = state.rest.kind;
  const step = update(state, msg);
  state = step.state;
  if (state.rest.kind === "peek" && was !== "peek") peeks++;
  if (state.rest.kind === "awake" && darkSince !== null) (darkMs += now - darkSince, (darkSince = null));
  if (state.rest.kind !== "awake" && darkSince === null) darkSince = now;
  step.effects.forEach((e) => schedule(e, now));
  if (SESSION && INPUT_MSGS.has(msg.type)) paint(now);
  else paintAt ??= Math.max(now, paintedAt + DATA_PAINT_MS);
};

// ---------------------------------------------------------------- the operator's hand

/** One gesture through the glasses' model: a list's own scroll never reaches the loop. */
function gesture(g: PadGesture, now: number) {
  gestures++;
  const step = press(shown, g, G2.gestures);
  shown = step.shown;
  if (step.msg) dispatch(step.msg, now);
}

const menuRows = () => {
  const b = view(state).body;
  return b.kind === "menu" ? b.items.map((i) => i.label) : null;
};
const cursorAt = () => {
  const b = view(state).body;
  return MENUS === "list" ? (shown?.selected ?? 0) : b.kind === "menu" ? (b.cursor ?? 0) : 0;
};

/** Scrolls the menu to the first row matching `re` and taps it. False when no row matches. */
function choose(re: RegExp, now: number): boolean {
  const rows = menuRows();
  const at = rows?.findIndex((r) => re.test(r)) ?? -1;
  if (at < 0) return false;
  for (let d = at - cursorAt(); d !== 0; d -= Math.sign(d)) gesture(d > 0 ? "next" : "previous", now);
  gesture("tap", now);
  return true;
}

/** Back to Now, and awake. */
function home(now: number) {
  if (state.rest.kind !== "awake") gesture("tap", now);
  while (state.nav.length > 1) gesture("double", now);
}

const ERRANDS: ((now: number) => void)[] = [
  // Glance at a card's menu and close it.
  (now) => ["tap", "next", "next", "previous", "double"].forEach((g) => gesture(g as PadGesture, now)),
  // Snooze, then think better of it.
  (now) => {
    gesture("tap", now);
    if (choose(/^Snooze$/, now)) ["next", "next", "double"].forEach((g) => gesture(g as PadGesture, now));
    gesture("double", now);
  },
  // Open a thread and send it a quick reply: from a card, or from Working past the last card.
  (now) => {
    for (let i = 0; i < 20 && top(state).kind === "home"; i++) {
      gesture("tap", now);
      if (choose(/^Open$/, now) || (choose(/^Working$/, now) && choose(/./, now))) break;
      gesture("double", now);
      gesture("next", now);
    }
    if (top(state).kind !== "thread") return;
    gesture("tap", now);
    if (!choose(/^Quick reply$/, now)) return;
    gesture("next", now);
    gesture("tap", now);
  },
  // Watch who is working, from the base card.
  (now) => {
    for (let i = 0; i < 30; i++) gesture("next", now);
    gesture("tap", now);
    if (choose(/^Working$/, now)) ["next", "next", "previous", "double"].forEach((g) => gesture(g as PadGesture, now));
    gesture("double", now);
    for (let i = 0; i < 30; i++) gesture("previous", now);
  },
  // Swipe through the deck.
  (now) => ["next", "next", "previous", "previous"].forEach((g) => gesture(g as PadGesture, now)),
];
const ERRAND_MS = 30_000;
const errands: { at: number; run: (now: number) => void }[] = SESSION
  ? Array.from({ length: Math.floor((end - start) / ERRAND_MS) }, (_, i) => ({ at: start + 10_000 + i * ERRAND_MS, run: ERRANDS[i % ERRANDS.length]! }))
  : [];

dispatch({ type: "t3.connection", status: "live" }, start);
if (REST_S) dispatch({ type: "rest.settings", settings: { afterMs: REST_S === "never" ? null : Number(REST_S) * 1000, count: true } }, start);
for (;;) {
  queue.sort((a, b) => a.at - b.at);
  const next = queue[0];
  if (paintAt !== null && (!next || paintAt <= next.at)) {
    paint(paintAt);
    continue;
  }
  if (errands.length && (!next || errands[0]!.at <= next.at)) {
    const errand = errands.shift()!;
    home(errand.at);
    errand.run(errand.at);
    home(errand.at);
    continue;
  }
  if (!next || next.at > end) break;
  queue.shift();
  if (next.tick !== undefined) {
    if (!clockOn || next.tick !== clockWant) continue;
    queue.push({ at: next.at + CLOCK_MS, msg: { type: "clock", now: next.at + CLOCK_MS }, tick: next.tick });
  }
  if (next.timer !== undefined && !timers.delete(next.timer)) continue;
  dispatch(next.msg, next.at);
}

const minutes = (end - start) / 60_000;

console.log(`${minutes.toFixed(1)} min, ${frames.length} shell frames (${(frames.length / minutes).toFixed(1)}/min)`);
console.log(`menus as ${MENUS}${SESSION ? `, ${gestures} gestures, ${sent} quick replies sent` : ""}`);
console.log(`paints: ${counts.rebuild} rebuild, ${counts.upgrade} text upgrade, ${counts.none} no change`);
console.log(`bridge calls: ${calls} (${counts.rebuild} rebuild, ${calls - counts.rebuild} text update)`);
console.log(`rebuilds per minute: ${(counts.rebuild / minutes).toFixed(2)}`);
console.log(`rebuild times (s): ${rebuildTimes.map((t) => ((t - start) / 1000).toFixed(0)).join(" ")}`);
console.log(`strip at the end: ${view(state).strip?.text}`);
if (darkSince !== null) darkMs += end - darkSince;
console.log(`at rest: ${((100 * darkMs) / (end - start)).toFixed(0)}% of the session, ${peeks} peeks`);
