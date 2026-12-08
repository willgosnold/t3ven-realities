#!/usr/bin/env bun
// Synthesizes the ear benchmark corpus: every sentence below in five Piper voices, as 16 kHz
// 16-bit mono WAVs with 250 ms of silence before the speech and 300 ms after it (release lands
// at the end of the file). Writes <out>/index.json for scripts/ear-bench.ts. Needs uv.
//
//   bun scripts/ear-corpus.ts [out-dir]            developer commands
//   bun scripts/ear-corpus.ts [out-dir] --named    commands full of names, for hints (HINTS below)
//
// Synthetic speech is clean and evenly paced. Accuracy on it flatters accuracy on real speech.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ensureModel } from "../ear/models.ts";
import { wavPcm16 } from "../src/voice/wav.ts";

export const SENTENCES = [
  "start a new thread in the web app and fix the OAuth redirect on a worktree",
  "run the tests again and commit if they pass",
  "approve it",
  "no, use the existing helper in the billing module instead",
  "open a pull request against main and ask for a review",
  "rebase the feature branch onto main and resolve the conflicts",
  "what is the agent doing right now",
  "also add a test for the zero tax case",
  "tell Jarvis to pause the deploy until I'm back at my desk",
  "refactor the websocket client so it reconnects with exponential backoff",
  "check the TypeScript errors in the server package and fix them",
  "yes, go ahead and delete the old migration file",
];

/** What the voice says, and how the operator would want it written. */
export const NAMED = [
  { say: "tell tee three pee oh to start a worktree in tee three ven realities", text: "tell T-3PO to start a worktree in t3ven-realities" },
  { say: "ask tee three pee oh what the parakeet thread is doing", text: "ask T-3PO what the Parakeet thread is doing" },
  { say: "steer the sherpa onnx thread to drop the whisper fallback", text: "steer the sherpa-onnx thread to drop the whisper fallback" },
  { say: "open the pea stack project and run the evals", text: "open the pstack project and run the evals" },
  { say: "send this to the ear lab thread, use moonshine for partials", text: "send this to the Ear Lab thread, use Moonshine for partials" },
  { say: "start a thread in even hub sim and fix the long press release", text: "start a thread in evenhub-sim and fix the long press release" },
  { say: "tell the kroko bakeoff thread to stop", text: "tell the Kroko bakeoff thread to stop" },
  { say: "approve the vitest migration in the qwen eval worktree", text: "approve the Vitest migration in the Qwen eval worktree" },
];

/** The hints a session would send: the names above among other projects and thread titles. */
export const HINTS = [
  "T-3PO", "t3ven-realities", "worktree", "Parakeet", "sherpa-onnx", "pstack", "Ear Lab", "Moonshine",
  "evenhub-sim", "Kroko", "Vitest", "Qwen", "t3code", "Fix OAuth redirect", "Refactor billing", "dotfiles",
];

const VOICES = [
  ["lessac", "vits-piper-en_US-lessac-high-fp16", "en_US-lessac-high"],
  ["kristin", "vits-piper-en_US-kristin-medium-fp16", "en_US-kristin-medium"],
  ["norman", "vits-piper-en_US-norman-medium-fp16", "en_US-norman-medium"],
  ["alan", "vits-piper-en_GB-alan-medium-fp16", "en_GB-alan-medium"],
  ["cori", "vits-piper-en_GB-cori-medium-fp16", "en_GB-cori-medium"],
] as const;

/** Any-rate 16-bit mono WAV to 16 kHz, linear interpolation, padded with silence. */
function to16k(file: Uint8Array): Uint8Array {
  const rate = new DataView(file.buffer, file.byteOffset).getUint32(24, true);
  const data = file.subarray(44);
  const src = new Int16Array(data.slice().buffer);
  const n = Math.floor((src.length * 16000) / rate);
  const out = new Int16Array(4000 + n + 4800);
  for (let i = 0; i < n; i++) {
    const x = (i * rate) / 16000;
    const i0 = Math.floor(x);
    out[4000 + i] = Math.round((src[i0] ?? 0) * (1 - (x - i0)) + (src[i0 + 1] ?? 0) * (x - i0));
  }
  const wav = new Uint8Array(44 + out.byteLength);
  const v = new DataView(wav.buffer);
  const tag = (at: number, s: string) => wav.set([...s].map((c) => c.charCodeAt(0)), at);
  tag(0, "RIFF");
  v.setUint32(4, 36 + out.byteLength, true);
  tag(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, 16000, true);
  v.setUint32(28, 32000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, "data");
  v.setUint32(40, out.byteLength, true);
  wav.set(new Uint8Array(out.buffer), 44);
  wavPcm16(wav);
  return wav;
}

if (import.meta.main) {
  const named = process.argv.includes("--named");
  const out = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? (named ? "/tmp/t3ven-ear-corpus-named" : "/tmp/t3ven-ear-corpus");
  const lines = named ? NAMED : SENTENCES.map((text) => ({ say: text, text }));
  mkdirSync(out, { recursive: true });
  const index: { file: string; voice: string; text: string; seconds: number }[] = [];
  for (const [name, model, onnx] of VOICES) {
    const dir = await ensureModel(model, "tts-models");
    for (const [i, { say, text }] of lines.entries()) {
      const piper = Bun.spawnSync(["uvx", "--from", "piper-tts==1.9.0", "piper", "-m", join(dir, `${onnx}.onnx`), "-f", "-"], { stdin: Buffer.from(say), stderr: "ignore" });
      if (piper.exitCode !== 0) throw new Error(`piper failed for ${name}`);
      const wav = to16k(new Uint8Array(piper.stdout));
      const file = join(out, `${name}-${String(i).padStart(2, "0")}.wav`);
      writeFileSync(file, wav);
      index.push({ file, voice: name, text, seconds: (wav.length - 44) / 32000 });
    }
    console.log(`${name}: ${lines.length} clips`);
  }
  writeFileSync(join(out, "index.json"), JSON.stringify(index, null, 1));
  console.log(`${index.length} clips in ${out}`);
}
