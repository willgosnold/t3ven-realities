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
//
// The recording holds real thread titles. Keep it out of git.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { connectT3 } from "../src/t3/client.ts";
import type { ShellItem } from "../src/t3/types.ts";
import { update, view } from "../src/hud/loop.ts";
import { layout, patch, type Container } from "../src/hud/page.ts";
import { effectKey, initialState, type Effect, type Msg } from "../src/hud/state.ts";

const [mode, file, secs] = process.argv.slice(2).filter((a, i, all) => !a.startsWith("--") && !["--paint-ms", "--rest"].includes(all[i - 1]!));
const why = process.argv.includes("--why");
const flag = (name: string) => (process.argv.indexOf(name) > 0 ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const DATA_PAINT_MS = Number(flag("--paint-ms") ?? 300);
const REST_S = flag("--rest");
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
const counts = { rebuild: 0, upgrade: 0, none: 0 };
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
  const next = layout(view(state), state.profile);
  const p = patch(onGlasses, next);
  counts[p.kind]++;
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
  paintAt ??= Math.max(now, paintedAt + DATA_PAINT_MS);
};

dispatch({ type: "t3.connection", status: "live" }, start);
if (REST_S) dispatch({ type: "rest.settings", settings: { afterMs: REST_S === "never" ? null : Number(REST_S) * 1000, count: true } }, start);
for (;;) {
  queue.sort((a, b) => a.at - b.at);
  const next = queue[0];
  if (paintAt !== null && (!next || paintAt <= next.at)) {
    paint(paintAt);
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
console.log(`paints: ${counts.rebuild} rebuild, ${counts.upgrade} text upgrade, ${counts.none} no change`);
console.log(`rebuilds per minute: ${(counts.rebuild / minutes).toFixed(2)}`);
console.log(`rebuild times (s): ${rebuildTimes.map((t) => ((t - start) / 1000).toFixed(0)).join(" ")}`);
console.log(`strip at the end: ${view(state).strip?.text}`);
if (darkSince !== null) darkMs += end - darkSince;
console.log(`at rest: ${((100 * darkMs) / (end - start)).toFixed(0)}% of the session, ${peeks} peeks`);
