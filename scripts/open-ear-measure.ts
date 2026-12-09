#!/usr/bin/env bun
// The open ear's numbers behind docs/WAKE.md: false wakes, caught wakes, the delay from the end of
// the name to the take, and what listening costs bob per hour. The spotter (ear/wake.ts) runs as
// the ear runs it, with the ear's own engine, on a virtual clock: 100 ms frames, each decode timed
// for real and the clock moved on by it.
//
//   nice bun scripts/open-ear-measure.ts [--threads 2] [--minutes 10] [--after 3,6] [--quiet 3] [--no-operator]
//
// Sets: the 158 public real-speech clips (~/.local/share/t3ven-ear/public, scripts/ear-public.py)
// and the operator's 40 recordings (~/.local/share/t3ven-ear/corpus), each played as it is and
// then with a wake phrase on its front, said by a Piper voice (alternating Hey T-3PO and T-3PO,
// the five voices in turn). For the operator's clips only counts come out. --after plays each
// addressed clip again a few seconds after other speech: the set's previous clip, as it is, then
// that many seconds of quiet, then the phrase and the clip, all through one spotter. --quiet plays it
// after that many seconds of quiet alone, which tells other speech apart from the quiet before it.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { sherpaEngine } from "../ear/engine.ts";
import { asWords, squash } from "../ear/hints.ts";
import { say, VOICES } from "../ear/say.ts";
import { spotter } from "../ear/wake.ts";
import { addressOf, WAKE_DEFAULTS, wakeNames } from "../src/voice/address.ts";
import { wavPcm16 } from "../src/voice/wav.ts";
import { speechSpan } from "./ear-live.ts";

const { values } = parseArgs({ options: { threads: { type: "string", default: "2" }, minutes: { type: "string", default: "10" }, cost: { type: "boolean", default: true }, sets: { type: "boolean", default: true }, after: { type: "string", default: "" }, quiet: { type: "string", default: "" }, operator: { type: "boolean", default: true } }, allowNegative: true });
const DATA = join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "t3ven-ear");
const SPOKEN: Record<string, string> = { "Hey T-3PO": "hey tee three pee oh", "T-3PO": "tee three pee oh" };
const FRAME = 1600;
/** Seconds of quiet between other speech and the phrase, for --after. */
const AFTER = values.after.split(",").filter(Boolean).map(Number);
/** Seconds of quiet alone before the phrase, for --quiet. */
const QUIET = values.quiet.split(",").filter(Boolean).map(Number);

const samplesOf = (file: string) => Float32Array.from(new Int16Array(wavPcm16(new Uint8Array(readFileSync(file))).slice().buffer), (v) => v / 32768);
const join2 = (a: Float32Array, b: Float32Array) => {
  const out = new Float32Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
};
const firstWord = (s: string) => squash(s.split(/\s+/).find((w) => /[a-z0-9]/i.test(w)) ?? "");

const engine = await sherpaEngine({ threads: Number(values.threads), silenceMs: 2000 });
const hints = asWords(["T-3PO", ...wakeNames(WAKE_DEFAULTS)]);

/** One clip through the spotter. `at` is when the take opened on the virtual clock, in seconds. */
async function spot(samples: Float32Array): Promise<{ woke: false } | { woke: true; at: number; take: Float32Array }> {
  const s = spotter({ engine, phrases: WAKE_DEFAULTS });
  let clock = 0;
  // Two seconds of quiet after the clip, so its stretch ends as it would in a room.
  const all = join2(samples, new Float32Array(32000));
  for (let i = 0; i * FRAME < all.length; i++) {
    const end = Math.min(all.length, (i + 1) * FRAME);
    clock = Math.max(clock, end / 16000);
    s.hear(all.subarray(i * FRAME, end));
    const due = s.due();
    if (!due) continue;
    const t0 = performance.now();
    const text = due.careful ? await engine.final(due.audio, hints) : await engine.partial(due.audio, hints);
    clock += (performance.now() - t0) / 1000;
    const w = s.heard(text);
    if (w) return { woke: true, at: clock, take: join2(w.audio, all.subarray(end)) };
  }
  return { woke: false };
}

interface Clip { file: string; text: string; set: string }
const pub: Clip[] = JSON.parse(readFileSync(join(DATA, "public", "index.json"), "utf8"));
const op: Clip[] = values.operator && existsSync(join(DATA, "corpus"))
  ? readdirSync(join(DATA, "corpus")).filter((f) => f.endsWith(".wav")).map((f) => ({ file: join(DATA, "corpus", f), text: "", set: "operator" }))
  : [];

// The phrases in each Piper voice, once.
const dir = mkdtempSync(join(tmpdir(), "t3ven-open-ear-"));
const fronts = new Map<string, Float32Array>();
try {
  const lines = VOICES.flatMap((v) => Object.entries(SPOKEN).map(([p, text]) => ({ voice: v, text, out: join(dir, `${v[0]}-${squash(p)}.wav`), key: `${v[0]}|${p}` })));
  await say(lines);
  for (const l of lines) fronts.set(l.key, samplesOf(l.out));
} finally {
  rmSync(dir, { recursive: true, force: true });
}

const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : "-");
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)] ?? NaN;
const p90 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(0.9 * (xs.length - 1))] ?? NaN;

async function measure(clips: Clip[]) {
  const r = { clips: clips.length, falseWakes: 0, addressed: 0, woke: 0, cut: 0, differs: 0, delays: [] as number[], after: AFTER.map(() => ({ woke: 0, early: 0 })), quiet: QUIET.map(() => 0) };
  let k = 0;
  for (const c of clips) {
    const body = samplesOf(c.file);
    if ((await spot(body)).woke) r.falseWakes++;
    const [voice, phrase] = [VOICES[k % VOICES.length]![0], Object.keys(SPOKEN)[k % 2]!];
    k++;
    const front = fronts.get(`${voice}|${phrase}`)!;
    r.addressed++;
    const addressed = join2(front, body);
    // The same phrase and clip after other speech: a take that opens before the phrase starts is a false wake on that speech.
    const other = samplesOf(clips[(k + clips.length - 2) % clips.length]!.file);
    for (const [j, gap] of AFTER.entries()) {
      const lead = join2(other, new Float32Array(gap * 16000));
      const after = await spot(join2(lead, addressed));
      if (after.woke && after.at * 16000 < lead.length) r.after[j]!.early++;
      else if (after.woke) r.after[j]!.woke++;
    }
    for (const [j, gap] of QUIET.entries()) if ((await spot(join2(new Float32Array(gap * 16000), addressed))).woke) r.quiet[j]!++;
    const got = await spot(addressed);
    if (!got.woke) continue;
    r.woke++;
    // From where the name's speech ends in its clip, found by loudness, to the take opening.
    r.delays.push(got.at - speechSpan(front)[1] / 1000);
    // The take must hold all of the clip after the name; a shorter take cut words off.
    if (got.take.length < body.length) r.cut++;
    // And what the recogniser makes of it: the clip's own first word among the take's first three after the name.
    const [take, plain] = [await engine.final(got.take, hints), await engine.final(body, hints)];
    const routed = addressOf(take, WAKE_DEFAULTS);
    const after = (routed.to === "t3po" ? routed.text : take).split(/\s+/).slice(0, 3).map((w) => squash(w));
    if (!after.includes(firstWord(plain))) r.differs++;
  }
  return r;
}

const t0 = process.cpuUsage();
const publicR = values.sets ? await measure(pub) : null;
const opR = values.sets ? await measure(op) : null;
const measureCpu = process.cpuUsage(t0);

// Cost: CPU seconds this process spends per minute of audio, scaled to an hour.
async function cost(audio: Float32Array): Promise<number> {
  const c0 = process.cpuUsage();
  await spot(audio);
  const c = process.cpuUsage(c0);
  return ((c.user + c.system) / 1e6 / (audio.length / 16000)) * 3600;
}
const minutes = values.cost ? Number(values.minutes) : 0;
const silenceHour = minutes ? await cost(new Float32Array(minutes * 60 * 16000)) : NaN;
// Ordinary talk: the public clean clips back to back with half a second between, no name.
const talkParts: Float32Array[] = [];
let talkLen = 0;
for (const c of pub.filter((c) => /clean/.test(c.set))) {
  if (talkLen > minutes * 60 * 16000) break;
  const s = join2(samplesOf(c.file), new Float32Array(8000));
  talkParts.push(s);
  talkLen += s.length;
}
const talk = new Float32Array(talkLen);
talkParts.reduce((at, p) => (talk.set(p, at), at + p.length), 0);
const talkHour = minutes ? await cost(talk) : NaN;

const afterHeads = [...QUIET.map((g) => ` Caught, after ${g} s of quiet |`), ...AFTER.map((g) => ` Caught, ${g} s after other speech |`)].join("");
console.log(`| Set | False wakes, played as is | Caught, a phrase in front |${afterHeads} Take cut words after the name | First word after the name heard differently | Delay, end of the name to the take: median, p90 |`);
console.log(`|---|---|---|${[...QUIET, ...AFTER].map(() => "---|").join("")}---|---|---|`);
for (const [name, r] of [["Public real speech", publicR], ["Operator's recordings", opR]] as const) {
  if (!r?.clips) continue;
  const afterCells = r.quiet.map((n) => ` ${n} of ${r.addressed} (${pct(n, r.addressed)}) |`).join("") + r.after.map((a) => ` ${a.woke} of ${r.addressed} (${pct(a.woke, r.addressed)})${a.early ? `, ${a.early} woke on the speech before` : ""} |`).join("");
  console.log(`| ${name}, ${r.clips} clips | ${r.falseWakes} of ${r.clips} | ${r.woke} of ${r.addressed} (${pct(r.woke, r.addressed)}) |${afterCells} ${r.cut} of ${r.woke} | ${r.differs} of ${r.woke} | ${median(r.delays).toFixed(2)} s, ${p90(r.delays).toFixed(2)} s |`);
}
if (minutes) console.log(`\nCost on bob, one process at ${values.threads} threads, CPU seconds per hour of audio: silence ${silenceHour.toFixed(0)} s (${((100 * silenceHour) / 3600).toFixed(1)}% of one core), ordinary talk with no name ${talkHour.toFixed(0)} s (${((100 * talkHour) / 3600).toFixed(1)}% of one core), over ${minutes} min of each.`);
console.log(`The whole run took ${((measureCpu.user + measureCpu.system) / 1e6).toFixed(0)} CPU s for the sets.`);
process.exit(0);
