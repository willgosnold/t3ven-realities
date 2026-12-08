#!/usr/bin/env bun
// The ear bench behind docs/EAR.md. Replays each corpus clip as 100 ms frames on a virtual clock:
// frame k arrives at (k+1)*100 ms, one worker decodes when the frame has arrived and the worker is
// free, and each decode is timed for real. Release is the end of the file. Partials and the final
// come from the same engine the service runs (ear/engine.ts), hint correction included.
//
//   bun scripts/ear-bench.ts [--engine parakeet] [--corpus real] [--rounds n] [--threads n] [--hints mode] [--min-seconds 5]
//   bun scripts/ear-bench.ts --whisper-port p     the final from a running whisper.cpp whisper-server
//
// Corpora (index.json, or one <name>.json beside each <name>.wav):
//   real       the operator's own recordings if there are any (labs/ear-record.html), else public
//   operator   ~/.local/share/t3ven-ear/corpus, recorded with labs/ear-record.html
//   public     ~/.local/share/t3ven-ear/public, real speech from VCTK and EdAcc (scripts/ear-public.py)
//   synthetic  /tmp/t3ven-ear-corpus, Piper voices (scripts/ear-corpus.ts)
//   named      /tmp/t3ven-ear-corpus-named, Piper voices full of names (scripts/ear-corpus.ts --named)
//   heldout    /tmp/t3ven-ear-corpus-heldout, words no session holds (scripts/ear-corpus.ts --heldout)
//   any other value is a directory.
// --hints says what the session sends with each clip: none, titles (projects and thread titles,
// all the app sent before), or vocabulary (src/voice/vocabulary.ts over the session in
// src/labs/ear/sentences.ts). The default is vocabulary for named, heldout and operator, none
// otherwise. --lexicon file adds a lexicon (scripts/lexicon.ts) to those hints, as the ear does.
// Names are scored against the session's vocabulary, or the held-out words on heldout.
// RUNS=file.json saves every clip's final and timing, SHOW=1 prints the clips with errors.
// Prints one JSON line per round, with WER per set of clips (clean, noisy, operator, ...):
//
//   final_*      ms from release to final text: all clips, and clips of 5 to 7.5 s (final_6s)
//   partials_s   partial text changes per second of audio, median over clips
//   rtf          compute seconds per audio second
//   wer          word error rate in percent (scripts/ear-score.ts normalizes both sides)
//   names        session vocabulary names in the references that the final spells right
//   false_snaps  hint words in a final that its reference does not have: a plain word turned into a term
//   others_cpu   cores busy outside this process during the round: the noise from other work
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { sherpaEngine } from "../ear/engine.ts";
import { asWords, correctWithHints } from "../ear/hints.ts";
import { dataDir } from "../ear/models.ts";
import { wavPcm16 } from "../src/voice/wav.ts";
import { HELD_OUT } from "../src/labs/ear/heldout.ts";
import { SESSION } from "../src/labs/ear/sentences.ts";
import { decodeLexicon, EAR_LIMITS, forTake, type Word } from "../src/voice/lexicon.ts";
import { vocabulary } from "../src/voice/vocabulary.ts";
import { falseSnaps, namesRight, wordErrors, words } from "./ear-score.ts";

const { values } = parseArgs({
  options: {
    engine: { type: "string", default: "parakeet" },
    corpus: { type: "string", default: "real" },
    rounds: { type: "string", default: "1" },
    threads: { type: "string", default: "2" },
    every: { type: "string", default: "300" },
    "whisper-port": { type: "string" },
    "hotword-score": { type: "string", default: "0" },
    hints: { type: "string" },
    lexicon: { type: "string" },
    "no-correct": { type: "boolean", default: false },
    limit: { type: "string" },
    "min-seconds": { type: "string", default: "0" },
  },
});
const threads = Number(values.threads);
const every = Number(values.every);

interface Clip {
  file: string;
  text: string;
  seconds: number;
  set: string;
  hints: readonly Word[];
  samples: Float32Array;
}

function corpusDir(name: string): string {
  const operator = join(dataDir(), "corpus");
  const dirs: Record<string, string> = {
    operator,
    public: join(dataDir(), "public"),
    synthetic: "/tmp/t3ven-ear-corpus",
    named: "/tmp/t3ven-ear-corpus-named",
    heldout: "/tmp/t3ven-ear-corpus-heldout",
  };
  if (name === "real") return readdirSync(operator, { withFileTypes: true }).some((f) => f.name.endsWith(".json")) ? operator : dirs.public!;
  return dirs[name] ?? name.replace(/^~/, homedir());
}

const SESSION_WORDS = vocabulary(SESSION);
const HINTS: Record<string, readonly string[]> = { none: [], titles: SESSION.names, vocabulary: SESSION_WORDS };
const LEXICON = values.lexicon ? decodeLexicon(JSON.parse(readFileSync(values.lexicon, "utf8"))).entries : null;

function loadCorpus(dir: string, hints: readonly Word[]): Clip[] {
  type Entry = { file: string; text: string; set?: string };
  const entries: Entry[] = existsSync(join(dir, "index.json"))
    ? JSON.parse(readFileSync(join(dir, "index.json"), "utf8"))
    : readdirSync(dir)
        .filter((f) => f.endsWith(".json"))
        .sort()
        .map((f) => ({ set: "operator", ...JSON.parse(readFileSync(join(dir, f), "utf8")), file: join(dir, f.replace(/\.json$/, ".wav")) }));
  return entries.map((e) => {
    const s16 = new Int16Array(wavPcm16(new Uint8Array(readFileSync(e.file))).slice().buffer);
    return { file: e.file, text: e.text, set: e.set ?? "all", hints, seconds: s16.length / 16000, samples: Float32Array.from(s16, (v) => v / 32768) };
  });
}

interface Run {
  partials: number[];
  final: string;
  finalAfterRelease: number;
  compute: number;
}

/** A single worker on a virtual clock: work starts when its input has arrived and the worker is free. */
function worker() {
  const w = {
    busyUntil: 0,
    compute: 0,
    async run<T>(arrive: number, fn: () => Promise<T>): Promise<[T, number]> {
      const t0 = performance.now();
      const out = await fn();
      const dt = performance.now() - t0;
      w.compute += dt;
      w.busyUntil = Math.max(w.busyUntil, arrive) + dt;
      return [out, w.busyUntil];
    },
  };
  return w;
}

const ms = (samples: number) => (samples / 16000) * 1000;
type Decode = (samples: Float32Array, hints: readonly Word[]) => Promise<string>;

/** Partials from re-decoding the growing buffer every `every` ms of audio (skipped while busy); the final from `final`. */
async function replay(clip: Clip, partial: Decode, final: Decode): Promise<Run> {
  const w = worker();
  const partials: number[] = [];
  let last = "";
  const step = (every / 1000) * 16000;
  for (let end = step; end <= clip.samples.length; end += step) {
    if (w.busyUntil > ms(end)) continue;
    const [text, at] = await w.run(ms(end), () => partial(clip.samples.subarray(0, end), clip.hints));
    if (text && text !== last) partials.push(at), (last = text);
  }
  const release = ms(clip.samples.length);
  const [text, at] = await w.run(release, () => final(clip.samples, clip.hints));
  return { partials, final: text, finalAfterRelease: at - release, compute: w.compute };
}

/** whisper.cpp's server, with the hints as the initial prompt. */
function whisperServer(port: number): Decode {
  return async (samples, hints) => {
    const pcm = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(samples[i]! * 32767)));
    const header = new DataView(new ArrayBuffer(44));
    [[0, "RIFF"], [8, "WAVEfmt "], [36, "data"]].forEach(([at, s]) => [...(s as string)].forEach((c, i) => header.setUint8((at as number) + i, c.charCodeAt(0))));
    header.setUint32(4, 36 + pcm.byteLength, true);
    header.setUint32(16, 16, true);
    header.setUint16(20, 1, true);
    header.setUint16(22, 1, true);
    header.setUint32(24, 16000, true);
    header.setUint32(28, 32000, true);
    header.setUint16(32, 2, true);
    header.setUint16(34, 16, true);
    header.setUint32(40, pcm.byteLength, true);
    const form = new FormData();
    form.append("file", new Blob([header.buffer, pcm.buffer]), "a.wav");
    form.append("response_format", "json");
    form.append("temperature", "0");
    if (hints.length) form.append("prompt", hints.map((h) => h.term).join(", "));
    const res = await fetch(`http://127.0.0.1:${port}/inference`, { method: "POST", body: form });
    return correctWithHints(((await res.json()) as { text: string }).text.trim(), hints);
  };
}

/** Busy CPU-ms of the whole machine, from /proc/stat. */
function machineBusyMs(): number {
  const f = readFileSync("/proc/stat", "utf8").split("\n")[0]!.trim().split(/\s+/).slice(1).map(Number);
  const idle = f[3]! + f[4]!;
  return ((f.reduce((a, b) => a + b, 0) - idle) * 1000) / 100;
}
const ownBusyMs = () => {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
};
const quantile = (xs: number[], p: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))]! : NaN);

const dir = corpusDir(values.corpus!);
const hintMode = values.hints ?? (values.corpus === "named" || values.corpus === "heldout" || dir === join(dataDir(), "corpus") ? "vocabulary" : "none");
if (!HINTS[hintMode]) throw new Error(`--hints is one of ${Object.keys(HINTS).join(", ")}`);
const hints = LEXICON ? forTake(HINTS[hintMode]!, LEXICON, EAR_LIMITS) : asWords(HINTS[hintMode]!);
const clips = loadCorpus(dir, hints)
  .filter((c) => c.seconds >= Number(values["min-seconds"]))
  .slice(0, values.limit ? Number(values.limit) : undefined);
const NAMES = clips.some((c) => c.set === "heldout") ? HELD_OUT.map((h) => h.term) : SESSION_WORDS;
const engine = await sherpaEngine({ engine: values.engine, threads, silenceMs: 2000, hotwordScore: Number(values["hotword-score"]), correct: !values["no-correct"] });
const final: Decode = values["whisper-port"] ? whisperServer(Number(values["whisper-port"])) : engine.final;
const name = values["whisper-port"] ? `whisper:${values["whisper-port"]}` : values.engine!;
await replay(clips[0]!, engine.partial, final); // warm up

for (let round = 0; round < Number(values.rounds); round++) {
  const [m0, o0, t0] = [machineBusyMs(), ownBusyMs(), performance.now()];
  const runs: (Run & Clip)[] = [];
  for (const c of clips) runs.push({ ...c, ...(await replay(c, engine.partial, final)) });
  if (process.env.RUNS) writeFileSync(process.env.RUNS, JSON.stringify(runs.map(({ samples, partials, ...r }) => r), null, 1));
  if (process.env.SHOW) for (const r of runs) if (wordErrors(r.text, r.final)) console.error(`  [${r.set}] ${r.text}\n      ${r.final}`);
  const othersCpu = (machineBusyMs() - m0 - (ownBusyMs() - o0)) / (performance.now() - t0);
  const wer = (rs: typeof runs) => +((100 * rs.reduce((a, r) => a + wordErrors(r.text, r.final), 0)) / rs.reduce((a, r) => a + words(r.text).length, 0)).toFixed(1);
  const sets = [...new Set(runs.map((r) => r.set))].sort();
  const six = runs.filter((r) => r.seconds >= 5 && r.seconds <= 7.5).map((r) => r.finalAfterRelease);
  const names = runs.flatMap((r) => namesRight(r.text, r.final, NAMES));
  const snaps = runs.flatMap((r) => falseSnaps(r.text, r.final, hints.map((h) => h.term)));
  console.log(JSON.stringify({
    engine: name, corpus: values.corpus, hints: hintMode, lexicon: LEXICON?.length ?? 0, words: hints.length, threads, round, clips: runs.length,
    final_p50: Math.round(quantile(runs.map((r) => r.finalAfterRelease), 0.5)),
    final_p90: Math.round(quantile(runs.map((r) => r.finalAfterRelease), 0.9)),
    final_6s_p50: Math.round(quantile(six, 0.5)), final_6s_max: Math.round(Math.max(...six)), clips_6s: six.length,
    partials_s: +quantile(runs.map((r) => r.partials.length / r.seconds), 0.5).toFixed(2),
    rtf: +(runs.reduce((a, r) => a + r.compute, 0) / 1000 / runs.reduce((a, r) => a + r.seconds, 0)).toFixed(3),
    wer: wer(runs), ...Object.fromEntries(sets.map((s) => [`wer_${s}`, wer(runs.filter((r) => r.set === s))])),
    empty_finals: runs.filter((r) => !r.final).length,
    names: `${names.filter(Boolean).length}/${names.length}`,
    false_snaps: snaps.length,
    others_cpu: +othersCpu.toFixed(2),
  }));
}
