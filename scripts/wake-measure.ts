#!/usr/bin/env bun
// The router's numbers behind docs/WAKE.md: how the recognisers write the wake phrases, how often
// an addressed sentence is caught, and how often an unaddressed one is taken for addressed.
//
//   bun scripts/wake-measure.ts [--threads 2] [--t3]
//
// Names corpus (/tmp/t3ven-ear-corpus-named, `bun scripts/ear-corpus.ts --named`): every other clip
// gets a wake phrase on its front, said by the clip's own Piper voice, alternating Hey T-3PO and
// T-3PO; the ear's engine decodes each clip as the ear would (Parakeet final, the session's hints
// snapped), and the router decides. The other half must stay unaddressed.
// Operator's recordings (~/.local/share/t3ven-ear/corpus): text only. Each is decoded as the ear
// would, then routed as it is and with each written form of a phrase the voices produced on its
// front. Counts only: no word of the operator's leaves this process.
// Thread addressing ("refactor billing thread, ..."), built here and not in the app: clips get a
// thread's name on their front instead, and a matcher picks a thread or none. It ships only if it
// never picks a wrong thread and never takes an unaddressed sentence.
// --t3 also sends the phrase clips through T3 Code's own speech (src/t3/speech.ts), live, at real
// time, with the session's words, using the server in .env.local. It reads nothing and sends no message.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { sherpaEngine } from "../ear/engine.ts";
import { asWords, squash } from "../ear/hints.ts";
import { say, VOICES, type Voice } from "../ear/say.ts";
import { SENTENCES, SESSION } from "../src/labs/ear/sentences.ts";
import { addressOf, WAKE_DEFAULTS, wakeNames } from "../src/voice/address.ts";
import { vocabulary } from "../src/voice/vocabulary.ts";
import { wavPcm16 } from "../src/voice/wav.ts";
import { liveRun } from "./ear-live.ts";

const { values } = parseArgs({ options: { threads: { type: "string", default: "2" }, t3: { type: "boolean", default: false }, compare: { type: "string" } } });
/** --compare <file.ts>: another router, run on the same decodes, so a change to the router is measured apart from Piper's variance. */
const other: typeof addressOf | null = values.compare ? ((await import(values.compare)) as { addressOf: typeof addressOf }).addressOf : null;

const NAMED = "/tmp/t3ven-ear-corpus-named";
const OPERATOR = join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "t3ven-ear", "corpus");
/** How each phrase is said: the way the names corpus says T-3PO. */
const SPOKEN: Record<string, string> = { "Hey T-3PO": "hey tee three pee oh", "T-3PO": "tee three pee oh" };
/** Thread titles of the corpus's session, each said with "thread" after it. */
const TITLES = ["Fix OAuth redirect", "Refactor billing", "Parakeet bakeoff", "Kroko streaming", "Qwen eval", "Ear Lab", "Vitest migration"];
const TITLE_SPOKEN: Record<string, string> = { "Fix OAuth redirect": "fix oh auth redirect", "Qwen eval": "qwen eval", "Ear Lab": "ear lab" };

const samplesOf = (file: string) => Float32Array.from(new Int16Array(wavPcm16(new Uint8Array(readFileSync(file))).slice().buffer), (v) => v / 32768);
const join2 = (a: Float32Array, b: Float32Array) => {
  const out = new Float32Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
};
const firstWord = (s: string) => squash(s.split(/\s+/).find((w) => /[a-z0-9]/i.test(w)) ?? "");

/** The session's words with the phrases' names, as the app sends them at a take. */
const words = asWords(vocabulary({ ...SESSION, names: [...wakeNames(WAKE_DEFAULTS), ...SESSION.names] }));
const engine = await sherpaEngine({ threads: Number(values.threads), silenceMs: 2000 });
const ear = (samples: Float32Array) => engine.final(samples, words);

/** A thread named at the start, as a lab: the full title, or a run of its words, then "thread". */
const LEAD = /^(?:\s*(?:um+|uh+|okay|ok|so|hey|hi)[\s,.]+)*/i;
function threadAddress(text: string): string | null {
  const said = text.replace(LEAD, "").split(/[\s,.:;!?]+/).filter(Boolean);
  const picks = new Set<string>();
  for (const title of TITLES) {
    const tw = title.split(/\s+/);
    for (let from = 0; from < tw.length; from++) {
      for (let to = from + 1; to <= tw.length; to++) {
        const key = squash(tw.slice(from, to).join(" "));
        const full = from === 0 && to === tw.length;
        for (let n = 1; n <= said.length && n <= 8; n++) {
          const head = squash(said.slice(0, n).join(" "));
          const thread = squash(said[n] ?? "") === "thread";
          if (head === key && (full || thread)) picks.add(title);
        }
      }
    }
  }
  return picks.size === 1 ? [...picks][0]! : picks.size > 1 ? "ambiguous" : null;
}

interface Clip { file: string; id: string; voice: string; text: string }
const named: Clip[] = existsSync(join(NAMED, "index.json")) ? JSON.parse(readFileSync(join(NAMED, "index.json"), "utf8")) : [];
if (!named.length) throw new Error(`no names corpus in ${NAMED}: run bun scripts/ear-corpus.ts --named`);

// Each voice says each phrase and each thread name once.
const dir = mkdtempSync(join(tmpdir(), "t3ven-wake-"));
const voiceOf = new Map<string, Voice>(VOICES.map((v) => [v[0], v]));
const fronts = new Map<string, Float32Array>();
try {
  const lines = VOICES.flatMap((v) => [
    ...Object.entries(SPOKEN).map(([p, s]) => ({ voice: v, text: s, out: join(dir, `${v[0]}-${squash(p)}.wav`), key: `${v[0]}|${p}` })),
    ...TITLES.map((t) => ({ voice: v, text: `${TITLE_SPOKEN[t] ?? t.toLowerCase()} thread`, out: join(dir, `${v[0]}-${squash(t)}.wav`), key: `${v[0]}|${t}` })),
  ]);
  await say(lines);
  for (const l of lines) fronts.set(l.key, samplesOf(l.out));
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// 1. How the ear writes the phrases alone, and Moonshine's first words.
const forms: { voice: string; phrase: string; final: string; partial: string }[] = [];
for (const v of VOICES) for (const p of Object.keys(SPOKEN)) {
  const s = fronts.get(`${v[0]}|${p}`)!;
  forms.push({ voice: v[0], phrase: p, final: await ear(s), partial: await engine.partial(s, words) });
}

// 2. Names corpus: half with a wake phrase, a quarter of all with a thread's name instead.
const phrases = Object.keys(SPOKEN);
const named_ = { addressed: 0, caught: 0, kept: 0, plain: 0, falseWake: 0, otherCaught: 0, otherFalse: 0, written: new Map<string, number>(), missed: [] as string[] };
const threads_ = { addressed: 0, right: 0, wrong: 0, missed: 0, plain: 0, falseThread: 0 };
let i = 0;
for (const clip of named) {
  const body = samplesOf(clip.file);
  const reference = SENTENCES.find((s) => s.id === clip.id)?.text ?? clip.text;
  const plain = await ear(body);
  const asIs = addressOf(plain, WAKE_DEFAULTS);
  named_.plain++;
  if (asIs.to === "t3po") named_.falseWake++;
  if (other?.(plain, WAKE_DEFAULTS).to === "t3po") named_.otherFalse++;
  threads_.plain++;
  if (threadAddress(plain)) threads_.falseThread++;
  if (i % 2 === 0) {
    const phrase = phrases[(i / 2) % phrases.length]!;
    const heard = await ear(join2(fronts.get(`${clip.voice}|${phrase}`)!, body));
    const routed = addressOf(heard, WAKE_DEFAULTS);
    named_.addressed++;
    const front = heard.split(/\s+/).slice(0, 4).join(" ");
    named_.written.set(front.replace(/[,.]$/, ""), (named_.written.get(front) ?? 0) + 1);
    if (other?.(heard, WAKE_DEFAULTS).to === "t3po") named_.otherCaught++;
    if (routed.to !== "t3po" || !routed.text) named_.missed.push(front);
    if (routed.to === "t3po" && routed.text) {
      named_.caught++;
      if (firstWord(routed.text) === firstWord(reference)) named_.kept++;
    }
  } else if (i % 4 === 1) {
    const title = TITLES[((i - 1) / 4) % TITLES.length]!;
    const heard = await ear(join2(fronts.get(`${clip.voice}|${title}`)!, body));
    const pick = threadAddress(heard);
    threads_.addressed++;
    if (pick === title) threads_.right++;
    else if (pick) threads_.wrong++;
    else threads_.missed++;
  }
  i++;
}

// 3. The operator's recordings, text only.
const written = [...new Set(forms.map((f) => f.final.replace(/[,.!?]+$/, "")))];
const op = { clips: 0, plain: 0, falseWake: 0, falseThread: 0, addressed: 0, caught: 0, kept: 0, otherCaught: 0, otherFalse: 0 };
if (existsSync(OPERATOR)) {
  for (const f of readdirSync(OPERATOR).filter((f) => f.endsWith(".wav"))) {
    const meta = JSON.parse(readFileSync(join(OPERATOR, f.replace(/\.wav$/, ".json")), "utf8")) as { set?: string };
    if (meta.set && meta.set !== "starter" && meta.set !== "operator") continue;
    const heard = await ear(samplesOf(join(OPERATOR, f)));
    op.clips++;
    op.plain++;
    if (addressOf(heard, WAKE_DEFAULTS).to === "t3po") op.falseWake++;
    if (other?.(heard, WAKE_DEFAULTS).to === "t3po") op.otherFalse++;
    if (threadAddress(heard)) op.falseThread++;
    for (const w of written) {
      op.addressed++;
      const routed = addressOf(`${w}, ${heard}`, WAKE_DEFAULTS);
      if (routed.to === "t3po" && routed.text) op.caught++;
      if (other?.(`${w}, ${heard}`, WAKE_DEFAULTS).to === "t3po") op.otherCaught++;
      if (routed.to === "t3po" && routed.text === heard.trim()) op.kept++;
    }
  }
}

// 4. T3 Code's own speech on the phrases, with a sentence after them.
const t3: { voice: string; phrase: string; final: string }[] = [];
if (values.t3) {
  const { t3Transcriber } = await import("../src/t3/speech.ts");
  const origin = process.env.VITE_T3_ORIGIN, token = process.env.VITE_T3_TOKEN;
  if (!origin || !token) throw new Error("--t3 needs VITE_T3_ORIGIN and VITE_T3_TOKEN (.env.local)");
  const tail = named.find((c) => c.id === "doing" && c.voice === "lessac")!;
  const transcriber = t3Transcriber({ origin, token, correct: null });
  for (const v of VOICES) for (const p of phrases) {
    const own = named.find((c) => c.id === "doing" && c.voice === v[0]) ?? tail;
    const samples = join2(fronts.get(`${v[0]}|${p}`)!, samplesOf(own.file));
    const run = await liveRun(transcriber, { file: own.file, text: "", set: "wake", seconds: samples.length / 16000, samples, hints: words }, { revise: false, context: [] });
    t3.push({ voice: v[0], phrase: p, final: run.error ? `(error: ${run.error})` : run.final });
  }
}

const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : "-");
console.log("## How the ear writes the phrases (Piper voices, alone)\n");
console.log("| Voice | Said | Parakeet final, session hints | Routed | Moonshine partial | Routed |\n|---|---|---|---|---|---|");
const yes = (t: string) => (addressOf(t, WAKE_DEFAULTS).to === "t3po" ? "yes" : "no");
for (const f of forms) console.log(`| ${f.voice} | ${f.phrase} | ${f.final} | ${yes(f.final)} | ${f.partial} | ${yes(f.partial)} |`);
if (t3.length) {
  console.log("\n## T3 Code's speech, the phrase then \"What is the agent doing right now?\"\n");
  console.log("| Voice | Said | T3's final | Routed to T-3PO |\n|---|---|---|---|");
  for (const f of t3) console.log(`| ${f.voice} | ${f.phrase} | ${f.final} | ${addressOf(f.final, WAKE_DEFAULTS).to === "t3po" ? "yes" : "no"} |`);
}
console.log("\n## The router\n");
console.log("| Set | Addressed, caught | Words after the name kept | Unaddressed, taken as addressed |\n|---|---|---|---|");
console.log(`| Names corpus, 5 Piper voices | ${named_.caught} of ${named_.addressed} (${pct(named_.caught, named_.addressed)}) | ${named_.kept} of ${named_.caught} | ${named_.falseWake} of ${named_.plain} |`);
console.log(`| Operator's recordings, text only, ${written.length} written forms each | ${op.caught} of ${op.addressed} (${pct(op.caught, op.addressed)}) | ${op.kept} of ${op.caught} | ${op.falseWake} of ${op.plain} |`);
if (other) {
  console.log(`| Names corpus, --compare router on the same decodes | ${named_.otherCaught} of ${named_.addressed} | | ${named_.otherFalse} of ${named_.plain} |`);
  console.log(`| Operator's recordings, --compare router | ${op.otherCaught} of ${op.addressed} | | ${op.otherFalse} of ${op.plain} |`);
}
console.log("\nWritten forms the operator's clips were given: " + written.map((w) => `"${w}"`).join(", "));
console.log("\nNames-corpus fronts the router missed: " + named_.missed.map((w) => `"${w}"`).join(", "));
console.log("\n## Thread addressing (lab, not shipped)\n");
console.log("| Set | Named a thread: right, wrong, missed | Unaddressed, taken for a thread |\n|---|---|---|");
console.log(`| Names corpus | ${threads_.right}, ${threads_.wrong}, ${threads_.missed} of ${threads_.addressed} | ${threads_.falseThread} of ${threads_.plain} |`);
console.log(`| Operator's recordings | - | ${op.falseThread} of ${op.plain} |`);
console.log("\nHow the front of each addressed names-corpus clip came out (first four words):");
for (const [w, n] of [...named_.written].sort((a, b) => b[1] - a[1])) console.log(`  ${n}x ${w}`);
process.exit(0);
