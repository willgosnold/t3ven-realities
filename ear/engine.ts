// The measured winner (docs/EAR.md): Moonshine re-decodes the growing buffer for partials,
// Parakeet decodes the whole utterance once on release. Both run on sherpa-onnx.
import { createRequire } from "node:module";
import { MODELS, ensureModel } from "./models.ts";
import type { Engine } from "./serve.ts";

interface OfflineRecognizer {
  createStream(): { acceptWaveform(w: { samples: Float32Array; sampleRate: number }): void };
  decodeAsync(stream: unknown): Promise<unknown>;
  getResult(stream: unknown): { text: string };
}
const sherpa = createRequire(import.meta.url)("sherpa-onnx-node") as {
  OfflineRecognizer: { createAsync(config: object): Promise<OfflineRecognizer> };
};

async function recognizer(modelConfig: object): Promise<(samples: Float32Array) => Promise<string>> {
  const rec = await sherpa.OfflineRecognizer.createAsync({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig });
  return async (samples) => {
    const stream = rec.createStream();
    stream.acceptWaveform({ samples, sampleRate: 16000 });
    await rec.decodeAsync(stream);
    return rec.getResult(stream).text.trim();
  };
}

export async function sherpaEngine(threads: number): Promise<Engine> {
  const [moon, para] = await Promise.all([ensureModel(MODELS.moonshine), ensureModel(MODELS.parakeet)]);
  const [partial, final] = await Promise.all([
    recognizer({
      moonshine: { encoder: `${moon}/encoder_model.ort`, mergedDecoder: `${moon}/decoder_model_merged.ort` },
      tokens: `${moon}/tokens.txt`,
      numThreads: threads,
    }),
    recognizer({
      transducer: { encoder: `${para}/encoder.int8.onnx`, decoder: `${para}/decoder.int8.onnx`, joiner: `${para}/joiner.int8.onnx` },
      modelType: "nemo_transducer",
      tokens: `${para}/tokens.txt`,
      numThreads: threads,
    }),
  ]);
  return { partial, final };
}
