#!/usr/bin/env bun
// Synthesizes the ear benchmark corpus: every sentence below in five Piper voices (ear/say.ts), as
// 16 kHz 16-bit mono WAVs with 250 ms of silence before the speech and 300 ms after it (release
// lands at the end of the file). Writes <out>/index.json for scripts/ear-bench.ts. Needs uv.
//
//   bun scripts/ear-corpus.ts [out-dir]            developer commands
//   bun scripts/ear-corpus.ts [out-dir] --named    the recorder's sentences, full of names (src/labs/ear/sentences.ts)
//   bun scripts/ear-corpus.ts [out-dir] --heldout  words no session holds (src/labs/ear/heldout.ts)
//   ... --other-voices                             two voices the lexicon's probe never uses
//
// Synthetic speech is clean and evenly paced. Accuracy on it flatters accuracy on real speech.
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OTHER_VOICES, say, VOICES } from "../ear/say.ts";
import { HELD_OUT_SENTENCES } from "../src/labs/ear/heldout.ts";
import { SENTENCES as NAMED } from "../src/labs/ear/sentences.ts";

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

if (import.meta.main) {
  const named = process.argv.includes("--named");
  const heldout = process.argv.includes("--heldout");
  const voices = process.argv.includes("--other-voices") ? OTHER_VOICES : VOICES;
  const set = named ? "named" : heldout ? "heldout" : "synthetic";
  const out = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? (set === "synthetic" ? "/tmp/t3ven-ear-corpus" : `/tmp/t3ven-ear-corpus-${set}`);
  const source = named ? NAMED : heldout ? HELD_OUT_SENTENCES : SENTENCES.map((text, i) => ({ id: `cmd-${i}`, text, say: text }));
  const lines = source.map(({ id, text, say }) => ({ id, text, say: say ?? text }));
  mkdirSync(out, { recursive: true });
  const jobs = voices.flatMap((voice) => lines.map((l, i) => ({ voice, text: l.say, out: join(out, `${voice[0]}-${String(i).padStart(2, "0")}.wav`), id: l.id, ref: l.text })));
  await say(jobs);
  const index = jobs.map((j) => ({ file: j.out, id: j.id, set, voice: j.voice[0], text: j.ref, seconds: (statSync(j.out).size - 44) / 32000 }));
  writeFileSync(join(out, "index.json"), JSON.stringify(index, null, 1));
  console.log(`${index.length} clips in ${out}`);
}
