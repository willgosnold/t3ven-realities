// The live half of scripts/ear-bench.ts: one clip at a time through a running service, fed at
// real-time speed through the same Transcriber the app holds, timed on the wall clock.
//
//   ear      the ear service (ear/main.ts) at --ear-url, with the secret from ~/.cache/t3ven-ear
//   t3       T3 Code's /ws/voice at VITE_T3_ORIGIN with VITE_T3_TOKEN (.env.local)
//
// Every time is in ms from the first frame. Where speech starts and ends comes from the clip's
// clean twin (`-noisy` -> `-clean`), so a noisy clip and its clean one share the same marks.
// Before each T3 clip the bench waits while T3 reports a take in progress, which may be the
// operator dictating, and it stops if T3 is slow to answer or fails three clips in a row.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { REVISE_WITHIN_MS } from "../src/voice/protocol.ts";
import { TranscriberError, type Hint, type Transcriber } from "../src/voice/transcriber.ts";
import { wavPcm16 } from "../src/voice/wav.ts";

export interface LiveClip {
  file: string;
  text: string;
  set: string;
  seconds: number;
  samples: Float32Array;
  hints: readonly Hint[];
}

export interface LiveRun {
  partials: { at: number; text: string }[];
  final: string;
  finalAt: number;
  /** When the hold was let go: the end of the clip. */
  release: number;
  speechFrom: number;
  speechTo: number;
  revised: string | null;
  revisedAt: number | null;
  error: string | null;
}

const FRAME = 1600;
const sleepUntil = (t0: number, at: number) => new Promise((r) => setTimeout(r, Math.max(0, t0 + at - performance.now())));

/** Where speech starts and ends: the first and last 20 ms window within 30 dB of the loudest. */
export function speechSpan(samples: Float32Array): [number, number] {
  const win = 320;
  const db: number[] = [];
  for (let at = 0; at + win <= samples.length; at += win) {
    let sum = 0;
    for (let i = at; i < at + win; i++) sum += samples[i]! ** 2;
    db.push(10 * Math.log10(sum / win + 1e-12));
  }
  const loud = Math.max(...db) - 30;
  const first = db.findIndex((d) => d >= loud);
  let last = db.length - 1;
  while (last > 0 && db[last]! < loud) last--;
  return [first * 20, (last + 1) * 20];
}

const s16 = (f: Float32Array) => {
  const out = new Uint8Array(f.length * 2);
  const v = new DataView(out.buffer);
  f.forEach((x, i) => v.setInt16(i * 2, Math.max(-32768, Math.min(32767, Math.round(x * 32768))), true));
  return out;
};

function cleanTwin(clip: LiveClip): Float32Array {
  const twin = clip.file.replace(/-noisy\.wav$/, "-clean.wav");
  if (twin === clip.file || !existsSync(twin)) return clip.samples;
  const pcm = new Int16Array(wavPcm16(new Uint8Array(readFileSync(twin))).slice().buffer);
  return Float32Array.from(pcm, (v) => v / 32768);
}

/** One take: 100 ms frames on the wall clock, `end()` when the clip is over, then a wait for the revision. */
export async function liveRun(transcriber: Transcriber, clip: LiveClip, { revise, context }: { revise: boolean; context: readonly string[] }): Promise<LiveRun> {
  const [speechFrom, speechTo] = speechSpan(cleanTwin(clip));
  const pcm = s16(clip.samples);
  const t0 = performance.now();
  const at = () => Math.round(performance.now() - t0);
  const run: LiveRun = { partials: [], final: "", finalAt: NaN, release: NaN, speechFrom, speechTo, revised: null, revisedAt: null, error: null };
  const session = transcriber.open({
    hints: clip.hints,
    context,
    revise,
    onPartial: (text) => run.partials.push({ at: at(), text }),
    onFinal: (text) => ((run.final = text), (run.finalAt = at())),
    onRevised: (text) => ((run.revised = text), (run.revisedAt = at())),
  });
  const frames = Math.ceil(clip.samples.length / FRAME);
  for (let k = 0; k < frames; k++) {
    await sleepUntil(t0, k * 100);
    session.push(pcm.subarray(k * FRAME * 2, (k + 1) * FRAME * 2));
  }
  await sleepUntil(t0, frames * 100);
  run.release = at();
  try {
    await Promise.race([session.end(), new Promise((_, no) => setTimeout(() => no(new TranscriberError("failed", "no final in 15 s")), 15_000))]);
  } catch (e) {
    session.cancel();
    run.error = e instanceof Error ? e.message : String(e);
    return run;
  }
  if (revise) await new Promise((r) => setTimeout(r, REVISE_WITHIN_MS + 300));
  return run;
}

/** CPU (cores) and resident memory (MB) of the processes whose command line contains every pattern, sampled every second. */
export function watchProcesses(...patterns: string[]) {
  const tick = 100;
  const last = new Map<number, number>();
  const samples: { cores: number; rssMb: number }[] = [];
  const read = () => {
    let cores = 0;
    let rss = 0;
    for (const d of readdirSync("/proc")) {
      if (!/^\d+$/.test(d)) continue;
      try {
        const cmd = readFileSync(`/proc/${d}/cmdline`, "utf8").replaceAll("\0", " ");
        if (!patterns.every((p) => cmd.includes(p))) continue;
        const stat = readFileSync(`/proc/${d}/stat`, "utf8").split(") ")[1]!.split(" ");
        const ticks = Number(stat[11]) + Number(stat[12]);
        const pid = Number(d);
        if (last.has(pid)) cores += (ticks - last.get(pid)!) / tick;
        last.set(pid, ticks);
        rss += (Number(stat[21]) * 4096) / 1e6;
      } catch {}
    }
    return { cores, rssMb: rss };
  };
  read();
  const timer = setInterval(() => samples.push(read()), 1000);
  return {
    stop() {
      clearInterval(timer);
      return samples;
    },
  };
}

/** Waits while T3 reports a take in progress. Throws when T3 is slow to answer, so the bench stops. */
export async function waitForT3(origin: string, token: string): Promise<number> {
  let waited = 0;
  for (;;) {
    const t0 = performance.now();
    const res = await fetch(`${origin}/api/voice/status`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) });
    const ms = performance.now() - t0;
    if (ms > 3000) throw new Error(`T3 took ${Math.round(ms)} ms to report its speech status: stopping`);
    const status = (await res.json()) as { state?: string };
    if (status.state !== "transcribing") return waited;
    // T3 still says so for a moment after the bench's own take closes, so look again soon.
    if (waited > 600_000) throw new Error("T3 has been busy for ten minutes: stopping");
    await new Promise((r) => setTimeout(r, 500));
    waited += 500;
  }
}
