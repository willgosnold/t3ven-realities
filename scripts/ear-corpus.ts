#!/usr/bin/env bun
// Synthesizes the ear benchmark corpus: every sentence below in five Piper voices, as 16 kHz
// 16-bit mono WAVs with 250 ms of silence before the speech and 300 ms after it (release lands
// at the end of the file). Writes <out>/index.json for scripts/ear-bench.ts. Needs uv.
//
//   bun scripts/ear-corpus.ts [out-dir]            developer commands
//   bun scripts/ear-corpus.ts [out-dir] --named    the recorder's sentences, full of names (src/labs/ear/sentences.ts)
//   bun scripts/ear-corpus.ts [out-dir] --cleanup  spoken self-corrections and dictated lists, in two voices;
//                                                  the text is what a perfect cleanup writes
//
// Synthetic speech is clean and evenly paced. Accuracy on it flatters accuracy on real speech.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ensureModel } from "../ear/models.ts";
import { SENTENCES as NAMED } from "../src/labs/ear/sentences.ts";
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

/** What T3's cleanup prompt promises to resolve: "make it 42, sorry, 24" and spoken lists. */
export const CLEANUP = [
  { id: "fix-number", say: "make it forty two, sorry, twenty four", text: "Make it 24." },
  { id: "fix-timeout", say: "set the timeout to five seconds, no wait, ten seconds", text: "Set the timeout to 10 seconds." },
  { id: "fix-thread", say: "send it to the web thread, I mean the billing thread", text: "Send it to the billing thread." },
  { id: "fix-target", say: "run the tests on staging, sorry, on production", text: "Run the tests on production." },
  { id: "fix-name", say: "rename it to fetch user, actually, load user", text: "Rename it to load user." },
  { id: "list-numbered", say: "three things. one, run the tests. two, fix the lint errors. three, open a pull request", text: "Three things:\n1. Run the tests.\n2. Fix the lint errors.\n3. Open a pull request." },
  { id: "list-ordinal", say: "add these to the readme. first, the install steps. second, the environment variables. third, the deploy command", text: "Add these to the readme:\n1. The install steps.\n2. The environment variables.\n3. The deploy command." },
  { id: "list-bullets", say: "bullet point, update the changelog. bullet point, bump the version. bullet point, tag the release", text: "- Update the changelog.\n- Bump the version.\n- Tag the release." },
  { id: "list-todo", say: "to do list. write the migration, backfill the data, drop the old column", text: "To do list:\n- Write the migration.\n- Backfill the data.\n- Drop the old column." },
  { id: "list-steps", say: "next steps. one, build it. two, ship it. three, watch the logs", text: "Next steps:\n1. Build it.\n2. Ship it.\n3. Watch the logs." },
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
  const cleanup = process.argv.includes("--cleanup");
  const set = named ? "named" : cleanup ? "cleanup" : "synthetic";
  const out = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? `/tmp/t3ven-ear-corpus${set === "synthetic" ? "" : `-${set}`}`;
  const lines = named ? NAMED.map(({ id, text, say }) => ({ id, text, say: say ?? text })) : cleanup ? CLEANUP : SENTENCES.map((text, i) => ({ id: `cmd-${i}`, say: text, text }));
  mkdirSync(out, { recursive: true });
  const index: { file: string; id: string; set: string; voice: string; text: string; seconds: number }[] = [];
  for (const [name, model, onnx] of cleanup ? VOICES.filter(([n]) => n === "lessac" || n === "alan") : VOICES) {
    const dir = await ensureModel(model, "tts-models");
    for (const [i, { id, say, text }] of lines.entries()) {
      const piper = Bun.spawnSync(["uvx", "--from", "piper-tts==1.9.0", "piper", "-m", join(dir, `${onnx}.onnx`), "-f", "-"], { stdin: Buffer.from(say), stderr: "ignore" });
      if (piper.exitCode !== 0) throw new Error(`piper failed for ${name}`);
      const wav = to16k(new Uint8Array(piper.stdout));
      const file = join(out, `${name}-${String(i).padStart(2, "0")}.wav`);
      writeFileSync(file, wav);
      index.push({ file, id, set, voice: name, text, seconds: (wav.length - 44) / 32000 });
    }
    console.log(`${name}: ${lines.length} clips`);
  }
  writeFileSync(join(out, "index.json"), JSON.stringify(index, null, 1));
  console.log(`${index.length} clips in ${out}`);
}
