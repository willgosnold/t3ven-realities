// The measured winner (docs/EAR.md) on sherpa-onnx: Moonshine re-decodes the growing buffer for
// partials, Parakeet decodes the whole utterance once at the end, Silero VAD hears the end of
// speech. Hints bias Parakeet through hotwords, and a correction pass snaps near-misses in both
// partials and finals to the hint's spelling.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { correctWithHints, squash } from "./hints.ts";
import { MODELS, ensureFile, ensureModel } from "./models.ts";
import type { Engine, SpeechState } from "./serve.ts";

interface Recognizer {
  createStream(hotwords?: string): { acceptWaveform(w: { samples: Float32Array; sampleRate: number }): void };
  decodeAsync(stream: unknown): Promise<unknown>;
  getResult(stream: unknown): { text: string; tokens?: string[] };
}
interface Vad {
  acceptWaveform(samples: Float32Array): void;
  isDetected(): boolean;
  isEmpty(): boolean;
}
const sherpa = createRequire(import.meta.url)("sherpa-onnx-node") as {
  OfflineRecognizer: { createAsync(config: object): Promise<Recognizer> };
  Vad: new (config: object, bufferSeconds: number) => Vad;
};

export interface EngineOptions {
  threads: number;
  /** Silence after speech that ends an utterance. */
  silenceMs: number;
  /**
   * How hard hint hotwords pull on Parakeet. 0, the default, turns them off and decodes greedily.
   * Above 0 Parakeet runs beam search: on the named corpus that spelled 2 more names in 70 and cost
   * about 90 ms per final (docs/EAR.md).
   */
  hotwordScore?: number;
  /** Snap near-misses to the hints' spelling. */
  correct?: boolean;
}

type Decoded = { text: string; tokens: number };

async function decoder(config: object): Promise<(samples: Float32Array, hotwords?: string) => Promise<Decoded>> {
  const rec = await sherpa.OfflineRecognizer.createAsync({ featConfig: { sampleRate: 16000, featureDim: 80 }, ...config });
  return async (samples, hotwords) => {
    const stream = hotwords ? rec.createStream(hotwords) : rec.createStream();
    stream.acceptWaveform({ samples, sampleRate: 16000 });
    await rec.decodeAsync(stream);
    const result = rec.getResult(stream);
    return { text: result.text.trim(), tokens: result.tokens?.length ?? 0 };
  };
}

/**
 * Moonshine's authors cap its output at about 6.5 tokens per second of audio. Past that, a greedy
 * decode is repeating itself on a word the buffer cut in half ("an oauth redirect an oauth
 * redirect ..." in 78 tokens for 5.25 s; healthy partials run 3 to 4 a second). sherpa-onnx sets
 * no such cap for Moonshine, so the ear applies it.
 */
export const MOONSHINE_TOKENS_PER_SECOND = 6.5;

export const ranAway = (tokens: number, samples: number): boolean => tokens > Math.ceil((samples / 16000) * MOONSHINE_TOKENS_PER_SECOND);

/**
 * Hints as sherpa hotwords: each phrase as Parakeet's own word pieces, longest match first.
 * Parakeet ships no bpe.vocab, so this approximates its tokenizer from tokens.txt.
 */
function hotwordEncoder(tokensFile: string, score: number) {
  const pieces = new Set(readFileSync(tokensFile, "utf8").split("\n").map((l) => l.slice(0, l.lastIndexOf(" "))));
  const encodeWord = (word: string) => {
    const out: string[] = [];
    for (let i = 0, w = `▁${word}`; i < w.length; ) {
      let j = w.length;
      while (j > i + 1 && !pieces.has(w.slice(i, j))) j--;
      out.push(w.slice(i, j));
      i = j;
    }
    return out;
  };
  let last: { hints: readonly string[]; encoded: string } = { hints: [], encoded: "" };
  return (hints: readonly string[]): string => {
    if (hints !== last.hints) {
      const phrases = hints.map((h) => h.split(/[\s-]+/).map(squash).filter(Boolean).flatMap(encodeWord).join(" ")).filter(Boolean);
      last = { hints, encoded: phrases.map((p) => `${p} :${score}`).join("/") };
    }
    return last.encoded;
  };
}

export async function sherpaEngine({ threads, silenceMs, hotwordScore = 0, correct = true }: EngineOptions): Promise<Engine> {
  const useHotwords = hotwordScore > 0;
  const [moon, para, vad] = await Promise.all([ensureModel(MODELS.moonshine), ensureModel(MODELS.parakeet), ensureFile(MODELS.vad)]);
  const [moonshine, parakeet] = await Promise.all([
    decoder({
      modelConfig: {
        moonshine: { encoder: `${moon}/encoder_model.ort`, mergedDecoder: `${moon}/decoder_model_merged.ort` },
        tokens: `${moon}/tokens.txt`,
        numThreads: threads,
      },
    }),
    decoder({
      decodingMethod: useHotwords ? "modified_beam_search" : "greedy_search",
      maxActivePaths: 4,
      modelConfig: {
        transducer: { encoder: `${para}/encoder.int8.onnx`, decoder: `${para}/decoder.int8.onnx`, joiner: `${para}/joiner.int8.onnx` },
        modelType: "nemo_transducer",
        tokens: `${para}/tokens.txt`,
        numThreads: threads,
      },
    }),
  ]);
  const hotwords = hotwordEncoder(`${para}/tokens.txt`, hotwordScore);
  const fix = (text: string, hints: readonly string[]) => (correct ? correctWithHints(text, hints) : text);
  const vadDetector = () =>
    new sherpa.Vad(
      { sileroVad: { model: vad, threshold: 0.5, minSilenceDuration: silenceMs / 1000, minSpeechDuration: 0.25, windowSize: 512 }, sampleRate: 16000, numThreads: 1 },
      70,
    );
  let spare: Vad | null = vadDetector();

  return {
    // A partial that ran away is no partial: the screen keeps the last one until the next decode.
    partial: async (samples, hints) => {
      const { text, tokens } = await moonshine(samples);
      return ranAway(tokens, samples.length) ? "" : fix(text, hints);
    },
    final: async (samples, hints) => fix((await parakeet(samples, useHotwords && hints.length ? hotwords(hints) : undefined)).text, hints),
    speechEnd() {
      const detector = spare ?? vadDetector();
      spare = null;
      setTimeout(() => (spare ??= vadDetector())); // building one takes 50-100 ms; keep it off the next start
      let heard = false;
      return {
        push(samples): SpeechState {
          detector.acceptWaveform(samples);
          if (!detector.isEmpty()) return "ended"; // a finished segment: speech, then silenceMs of quiet
          heard ||= detector.isDetected();
          return heard ? "speaking" : "waiting";
        },
      };
    },
  };
}
