// Model files live in a cache directory outside the repo and download on first use.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const RELEASES = "https://github.com/k2-fsa/sherpa-onnx/releases/download";

export const MODELS = {
  /** Partials: Moonshine base, English, int8. MIT. 106 MB download. */
  moonshine: "sherpa-onnx-moonshine-base-en-quantized-2026-02-27",
  /** Finals: NVIDIA Parakeet TDT 0.6B v2, English, int8. CC-BY-4.0. 460 MB download. */
  parakeet: "sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8",
  /** End of speech: Silero VAD v5. MIT. 2 MB, a single file. */
  vad: "silero_vad_v5.onnx",
} as const;

/** What the phone page calls the models above that run with no setting, and what each does. */
export const FIXED_MODELS = [
  { name: "Moonshine base", does: "writes your words while you speak", model: MODELS.moonshine },
  { name: "Silero VAD v5", does: "hears you stop", model: MODELS.vad },
] as const;

export function cacheDir(): string {
  return process.env.EAR_CACHE ?? join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "t3ven-ear");
}

/** Data the ear keeps for good, such as the operator's recordings: outside the repo, never in a log. */
export function dataDir(): string {
  return process.env.EAR_DATA ?? join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "t3ven-ear");
}

/** Returns the path of a single-file model, downloading it first if it is missing. */
export async function ensureFile(name: string, cache = cacheDir()): Promise<string> {
  const file = join(cache, name);
  if (existsSync(file)) return file;
  mkdirSync(cache, { recursive: true });
  console.log(`ear: downloading ${name} into ${cache}`);
  const res = await fetch(`${RELEASES}/asr-models/${name}`);
  if (!res.ok) throw new Error(`download ${name} failed: HTTP ${res.status}`);
  await Bun.write(`${file}.partial`, res);
  renameSync(`${file}.partial`, file);
  return file;
}

/** Returns the model's directory, downloading and unpacking it first if it is missing. */
export async function ensureModel(name: string, release: "asr-models" | "tts-models" = "asr-models", cache = cacheDir()): Promise<string> {
  const dir = join(cache, name);
  if (existsSync(dir)) return dir;
  mkdirSync(cache, { recursive: true });
  const staging = join(cache, `.${name}.partial`);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging);
  const archive = join(staging, "model.tar.bz2");
  console.log(`ear: downloading ${name} into ${cache}`);
  const res = await fetch(`${RELEASES}/${release}/${name}.tar.bz2`);
  if (!res.ok) throw new Error(`download ${name} failed: HTTP ${res.status}`);
  await Bun.write(archive, res);
  const tar = spawnSync("tar", ["xjf", archive, "-C", staging, "--exclude", "test_wavs"], { stdio: "inherit" });
  if (tar.status !== 0) throw new Error(`unpacking ${name} failed`);
  renameSync(join(staging, name), dir);
  rmSync(staging, { recursive: true, force: true });
  return dir;
}
