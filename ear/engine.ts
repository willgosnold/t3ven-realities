// The ear's engines on sherpa-onnx. Every engine shares the partials (Moonshine re-decodes the
// growing buffer), the end of speech (Silero VAD) and the hint correction; they differ in the
// model that writes the final text once the utterance ends. `--engine` picks it from FINALS.
// The measurements behind the choice are in docs/EAR.md.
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

/** Decodes a whole utterance, 16 kHz mono float samples, into text. */
export type Final = (samples: Float32Array, hints: readonly string[]) => Promise<string>;

export interface FinalOptions {
  threads: number;
  /** How hard hint hotwords pull, for models that take them. 0 turns them off. */
  hotwordScore: number;
}

/** The models that can write the final text, by the name `--engine` takes. */
export const FINALS: Record<string, { model: string; load(dir: string, o: FinalOptions): Promise<Final> }> = {
  /** NVIDIA Parakeet TDT 0.6B v2, English, int8. CC-BY-4.0. */
  parakeet: { model: MODELS.parakeet, load: parakeet },
  /** NVIDIA Parakeet unified 0.6B (April 2026), English, int8, offline mode. */
  "parakeet-unified": { model: "sherpa-onnx-nemo-parakeet-unified-en-0.6b-int8-non-streaming", load: parakeet },
  "parakeet-v3": { model: "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8", load: parakeet },
  /** Qwen3-ASR 0.6B, int8. Apache-2.0. Takes hints only when built, so it runs without them. */
  qwen3: {
    model: "sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
    load: async (dir, { threads }) => {
      const decode = await decoder({
        featConfig: { sampleRate: 16000, featureDim: 128 },
        modelConfig: {
          qwen3Asr: { convFrontend: `${dir}/conv_frontend.onnx`, encoder: `${dir}/encoder.int8.onnx`, decoder: `${dir}/decoder.int8.onnx`, tokenizer: `${dir}/tokenizer`, maxNewTokens: 256 },
          numThreads: threads,
        },
      });
      return async (samples) => (await decode(samples)).text;
    },
  },
};

export interface EngineOptions extends Partial<FinalOptions> {
  /** A key of FINALS. */
  engine?: string;
  threads: number;
  /** Silence after speech that ends an utterance. */
  silenceMs: number;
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

/** A NeMo transducer. With a hotword score above 0 it runs beam search biased toward the hints. */
async function parakeet(dir: string, { threads, hotwordScore }: FinalOptions): Promise<Final> {
  const decode = await decoder({
    decodingMethod: hotwordScore > 0 ? "modified_beam_search" : "greedy_search",
    maxActivePaths: 4,
    modelConfig: {
      transducer: { encoder: `${dir}/encoder.int8.onnx`, decoder: `${dir}/decoder.int8.onnx`, joiner: `${dir}/joiner.int8.onnx` },
      modelType: "nemo_transducer",
      tokens: `${dir}/tokens.txt`,
      numThreads: threads,
    },
  });
  const hotwords = hotwordEncoder(`${dir}/tokens.txt`, hotwordScore);
  return async (samples, hints) => (await decode(samples, hotwordScore > 0 && hints.length ? hotwords(hints) : undefined)).text;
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

export async function sherpaEngine({ engine = "parakeet", threads, silenceMs, hotwordScore = 0, correct = true }: EngineOptions): Promise<Engine> {
  const spec = FINALS[engine];
  if (!spec) throw new Error(`unknown engine ${engine}; one of ${Object.keys(FINALS).join(", ")}`);
  const [moon, dir, vad] = await Promise.all([ensureModel(MODELS.moonshine), ensureModel(spec.model), ensureFile(MODELS.vad)]);
  const [moonshine, final] = await Promise.all([
    decoder({
      modelConfig: {
        moonshine: { encoder: `${moon}/encoder_model.ort`, mergedDecoder: `${moon}/decoder_model_merged.ort` },
        tokens: `${moon}/tokens.txt`,
        numThreads: threads,
      },
    }),
    spec.load(dir, { threads, hotwordScore }),
  ]);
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
    final: async (samples, hints) => fix(await final(samples, hints), hints),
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
