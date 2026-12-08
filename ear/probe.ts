// Asks the recogniser how it hears a word: five Piper voices each say it inside a different
// carrier sentence, the final model decodes each clip with no hints, and `heardAs` cuts the word
// back out. Results are cached by what was said, so a rebuild probes only new words. Everything
// stays on this machine: the words, the audio (a private temporary folder, deleted after) and the cache.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { wavPcm16 } from "../src/voice/wav.ts";
import { FINALS, type Final } from "./engine.ts";
import { writePrivate } from "./lexicon.ts";
import { heardAs, type Heard } from "./mine.ts";
import { ensureModel } from "./models.ts";
import { say, VOICES } from "./say.ts";

/** Plain words around the probed word. Each voice uses a different one. */
export const CARRIERS: readonly (readonly [string, string])[] = [
  ["please look at", "before lunch"],
  ["I was talking about", "with the team"],
  ["the next step is", "and then we stop"],
  ["can you check", "for me today"],
  ["we used", "again this morning"],
];

/** Bump when the voices, carriers or recogniser change, so old answers are asked again. */
const VERSION = 1;

/** The final model with no hints: what the recogniser writes on its own. */
export async function rawRecogniser(threads = 2, engine = "parakeet"): Promise<Final> {
  const spec = FINALS[engine];
  if (!spec) throw new Error(`unknown engine ${engine}; one of ${Object.keys(FINALS).join(", ")}`);
  return spec.load(await ensureModel(spec.model), { threads, hotwordScore: 0 });
}

function samplesOf(file: string): Float32Array {
  const s16 = new Int16Array(wavPcm16(new Uint8Array(readFileSync(file))).slice().buffer);
  return Float32Array.from(s16, (v) => v / 32768);
}

export interface ProbeCache {
  get(say: string): Heard | undefined;
  set(say: string, heard: Heard): void;
  save(): void;
}

/** The cache file, owner-only: it holds the operator's words. */
export function probeCache(file: string): ProbeCache {
  let saved: Record<string, Heard> = {};
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as { version?: number; heard?: Record<string, Heard> };
    if (raw.version === VERSION && raw.heard) saved = raw.heard;
  } catch {}
  return {
    get: (s) => saved[s],
    set: (s, h) => void (saved[s] = h),
    save: () => writePrivate(file, JSON.stringify({ version: VERSION, heard: saved }) + "\n"),
  };
}

/**
 * How the recogniser hears each spoken form not in the cache, in batches, into the cache.
 * Returns the time spent in synthesis and in decoding.
 */
export async function probe(says: readonly string[], cache: ProbeCache, decode: Final, batch = 100): Promise<{ synthMs: number; decodeMs: number }> {
  const todo = [...new Set(says)].filter((s) => !cache.get(s));
  const dir = mkdtempSync(join(tmpdir(), "t3ven-probe-"));
  let synthMs = 0, decodeMs = 0;
  try {
    for (let at = 0; at < todo.length; at += batch) {
      const part = todo.slice(at, at + batch);
      const lines = part.flatMap((s, i) => VOICES.map((voice, v) => {
        const [before, after] = CARRIERS[(i + v) % CARRIERS.length]!;
        return { voice, text: `${before} ${s} ${after}`, out: join(dir, `${at + i}-${v}.wav`), s, before, after };
      }));
      let t0 = performance.now();
      await say(lines);
      synthMs += performance.now() - t0;
      t0 = performance.now();
      const results = new Map<string, (string | null)[]>();
      for (const l of lines) {
        const hyp = await decode(samplesOf(l.out), []);
        results.set(l.s, [...(results.get(l.s) ?? []), heardAs(l.before, l.after, hyp)]);
        rmSync(l.out);
      }
      decodeMs += performance.now() - t0;
      for (const [s, r] of results) cache.set(s, r);
      cache.save();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return { synthMs, decodeMs };
}
