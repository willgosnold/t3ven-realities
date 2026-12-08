#!/usr/bin/env bun
// The ear engine bakeoff behind docs/EAR.md. Replays each corpus clip as 100 ms frames on a
// virtual clock: frame k arrives at (k+1)*100 ms, one worker decodes when the frame has arrived
// and the worker is free, and each decode is timed for real. Release is the end of the file.
//
//   bun scripts/ear-bench.ts <engine> [--corpus dir] [--rounds n] [--threads n] [--every ms] [--whisper-port p]
//   bun scripts/ear-bench.ts ear --named [--decoding greedy_search] [--hotword-score 0] [--no-correct]
//
// Engines: ear (ear/engine.ts, exactly what the service runs, with hints when --named),
// moonshine+parakeet, parakeet, moonshine, kroko, nemotron, parakeet-stream, and whisper (a
// running whisper.cpp whisper-server, any model). --named reads the corpus from
// `ear-corpus.ts --named`, sends its HINTS, and counts how many names come out spelled right.
// Models come from the ear cache (EAR_CACHE) and download on first use. Make the corpus with
// scripts/ear-corpus.ts. Prints one JSON line per round.
//
//   final_*      ms from release to final text, all clips and clips of 4.5 s or more
//   partials_s   partial text changes per second of audio, median over clips
//   rtf          compute seconds per audio second
//   wer          word error rate in percent, case and punctuation ignored, and these compounds
//                counted as one word whether split or joined: typescript worktree websocket backoff
//   names        hint names in the references that the final spells right (squashed, as in ear/hints.ts)
//   others_cpu   cores busy outside this process during the round: the noise from other work
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { sherpaEngine } from "../ear/engine.ts";
import { squash } from "../ear/hints.ts";
import { ensureModel, MODELS } from "../ear/models.ts";
import { HINTS } from "./ear-corpus.ts";
import { wavPcm16 } from "../src/voice/wav.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    corpus: { type: "string" },
    rounds: { type: "string", default: "1" },
    threads: { type: "string", default: "4" },
    every: { type: "string", default: "300" },
    "whisper-port": { type: "string" },
    named: { type: "boolean", default: false },
    decoding: { type: "string", default: "modified_beam_search" },
    "hotword-score": { type: "string", default: "2" },
    "no-correct": { type: "boolean", default: false },
  },
});
const hints = values.named ? HINTS : [];
const threads = Number(values.threads);
const every = Number(values.every);
const FRAME = 1600;
const TAIL_MS = 600; // streaming models need trailing silence to flush their last chunk

const sherpa = createRequire(import.meta.url)("sherpa-onnx-node");

type Decode = (samples: Float32Array) => Promise<string>;
interface Run {
  partials: number[];
  final: string;
  finalAfterRelease: number;
  compute: number;
}
type Engine = (samples: Float32Array) => Promise<Run>;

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

/** Partials from re-decoding the growing buffer every `every` ms of audio (skipped while busy); the final from `final`. */
function redecode(partial: Decode, final: Decode): Engine {
  return async (samples) => {
    const w = worker();
    const partials: number[] = [];
    let last = "";
    for (let end = (every / 1000) * 16000; end <= samples.length; end += (every / 1000) * 16000) {
      if (w.busyUntil > ms(end)) continue;
      const [text, at] = await w.run(ms(end), () => partial(samples.subarray(0, end)));
      if (text && text !== last) partials.push(at), (last = text);
    }
    const release = ms(samples.length);
    const [text, at] = await w.run(release, () => final(samples));
    return { partials, final: text, finalAfterRelease: at - release, compute: w.compute };
  };
}

function streaming(modelConfig: object): Engine {
  const rec = new sherpa.OnlineRecognizer({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig });
  return async (samples) => {
    const w = worker();
    const s = rec.createStream();
    const partials: number[] = [];
    let last = "";
    const step = (fn: () => void) => async () => {
      fn();
      while (rec.isReady(s)) rec.decode(s);
      return (rec.getResult(s).text as string).trim();
    };
    for (let at = 0; at < samples.length; at += FRAME) {
      const chunk = samples.subarray(at, at + FRAME);
      const [text, done] = await w.run(ms(at + chunk.length), step(() => s.acceptWaveform({ samples: chunk, sampleRate: 16000 })));
      if (text && text !== last) partials.push(done), (last = text);
    }
    const release = ms(samples.length);
    const [text, at] = await w.run(release, step(() => {
      s.acceptWaveform({ samples: new Float32Array((TAIL_MS / 1000) * 16000), sampleRate: 16000 });
      s.inputFinished();
    }));
    return { partials, final: text, finalAfterRelease: at - release, compute: w.compute };
  };
}

async function offline(modelConfig: object): Promise<Decode> {
  const rec = await sherpa.OfflineRecognizer.createAsync({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig });
  return async (samples) => {
    const s = rec.createStream();
    s.acceptWaveform({ samples, sampleRate: 16000 });
    await rec.decodeAsync(s);
    return (rec.getResult(s).text as string).trim();
  };
}

function whisper(port: number): Decode {
  return async (samples) => {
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
    const res = await fetch(`http://127.0.0.1:${port}/inference`, { method: "POST", body: form });
    return ((await res.json()) as { text: string }).text.trim();
  };
}

const transducer = (dir: string, suffix: string) => ({
  transducer: { encoder: `${dir}/encoder${suffix}`, decoder: `${dir}/decoder${suffix}`, joiner: `${dir}/joiner${suffix}` },
  tokens: `${dir}/tokens.txt`,
  numThreads: threads,
});
const moonshine = async () => {
  const d = await ensureModel(MODELS.moonshine);
  return offline({ moonshine: { encoder: `${d}/encoder_model.ort`, mergedDecoder: `${d}/decoder_model_merged.ort` }, tokens: `${d}/tokens.txt`, numThreads: threads });
};
const parakeet = async () => offline({ ...transducer(await ensureModel(MODELS.parakeet), ".int8.onnx"), modelType: "nemo_transducer" });

const ENGINES: Record<string, () => Promise<Engine>> = {
  ear: async () => {
    const e = await sherpaEngine({
      threads,
      silenceMs: 2000,
      decoding: values.decoding as "greedy_search" | "modified_beam_search",
      hotwordScore: Number(values["hotword-score"]),
      correct: !values["no-correct"],
    });
    return redecode((s) => e.partial(s, hints), (s) => e.final(s, hints));
  },
  "moonshine+parakeet": async () => redecode(await moonshine(), await parakeet()),
  parakeet: async () => {
    const p = await parakeet();
    return redecode(p, p);
  },
  moonshine: async () => {
    const m = await moonshine();
    return redecode(m, m);
  },
  kroko: async () => streaming(transducer(await ensureModel("sherpa-onnx-streaming-zipformer-en-kroko-2025-08-06"), ".onnx")),
  nemotron: async () => streaming(transducer(await ensureModel("sherpa-onnx-nemotron-3.5-asr-streaming-0.6b-160ms-int8-2026-06-11"), ".int8.onnx")),
  "parakeet-stream": async () => streaming(transducer(await ensureModel("sherpa-onnx-nemo-parakeet-unified-en-0.6b-int8-streaming-560ms"), ".int8.onnx")),
  whisper: async () => {
    if (!values["whisper-port"]) throw new Error("whisper needs --whisper-port of a running whisper-server");
    const w = whisper(Number(values["whisper-port"]));
    return redecode(w, w);
  },
};

const COMPOUNDS: [RegExp, string][] = [[/\btype script\b/g, "typescript"], [/\bwork tree\b/g, "worktree"], [/\bweb socket\b/g, "websocket"], [/\bback off\b/g, "backoff"]];
function words(s: string): string[] {
  let t = s.toLowerCase().replace(/[-_]/g, " ").replace(/[^a-z0-9' ]/g, "").replace(/\s+/g, " ");
  for (const [re, w] of COMPOUNDS) t = t.replace(re, w);
  return t.split(" ").filter(Boolean);
}
function wordErrors(ref: string, hyp: string): number {
  const r = words(ref), h = words(hyp);
  let prev = Array.from({ length: h.length + 1 }, (_, j) => j);
  for (let i = 1; i <= r.length; i++) {
    const row = [i];
    for (let j = 1; j <= h.length; j++) row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (r[i - 1] === h[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[h.length]!;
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

const name = positionals[0] ?? "moonshine+parakeet";
const make = ENGINES[name];
if (!make) throw new Error(`unknown engine ${name}; one of ${Object.keys(ENGINES).join(", ")}`);
const engine = await make();
const corpus = values.corpus ?? (values.named ? "/tmp/t3ven-ear-corpus-named" : "/tmp/t3ven-ear-corpus");
const clips = (JSON.parse(readFileSync(`${corpus}/index.json`, "utf8")) as { file: string; text: string; seconds: number }[]).map((c) => {
  const pcm = wavPcm16(new Uint8Array(readFileSync(c.file)));
  const s16 = new Int16Array(pcm.slice().buffer);
  return { ...c, samples: Float32Array.from(s16, (v) => v / 32768) };
});
await engine(clips[0]!.samples); // warm up
const quantile = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))]!;

for (let round = 0; round < Number(values.rounds); round++) {
  const [m0, o0, t0] = [machineBusyMs(), ownBusyMs(), performance.now()];
  const runs: (Run & { text: string; seconds: number })[] = [];
  for (const c of clips) runs.push({ ...(await engine(c.samples)), text: c.text, seconds: c.seconds });
  if (process.env.SHOW) for (const r of runs) if (wordErrors(r.text, r.final)) console.error(`  ${r.final}`);
  const othersCpu = (machineBusyMs() - m0 - (ownBusyMs() - o0)) / (performance.now() - t0);
  const long = runs.filter((r) => r.seconds >= 4.5).map((r) => r.finalAfterRelease);
  const all = runs.map((r) => r.finalAfterRelease);
  const errors = runs.reduce((a, r) => a + wordErrors(r.text, r.final), 0);
  const refWords = runs.reduce((a, r) => a + words(r.text).length, 0);
  const names = runs.flatMap((r) => HINTS.filter((h) => squash(r.text).includes(squash(h))).map((h) => squash(r.final).includes(squash(h))));
  console.log(JSON.stringify({
    engine: name, threads, every, round, clips: runs.length,
    final_p50: Math.round(quantile(all, 0.5)), final_p90: Math.round(quantile(all, 0.9)),
    final_long_p50: Math.round(quantile(long, 0.5)), final_long_max: Math.round(Math.max(...long)), long_clips: long.length,
    partials_s: +quantile(runs.map((r) => r.partials.length / r.seconds), 0.5).toFixed(2),
    rtf: +(runs.reduce((a, r) => a + r.compute, 0) / 1000 / runs.reduce((a, r) => a + r.seconds, 0)).toFixed(3),
    wer: +((100 * errors) / refWords).toFixed(1), errors, words: refWords, empty_finals: runs.filter((r) => !r.final).length,
    names: `${names.filter(Boolean).length}/${names.length}`,
    others_cpu: +othersCpu.toFixed(2),
  }));
}
