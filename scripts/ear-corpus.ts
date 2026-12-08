#!/usr/bin/env bun
// Synthesizes the ear benchmark corpus: every sentence below in five Piper voices (ear/say.ts), as
// 16 kHz 16-bit mono WAVs with 250 ms of silence before the speech and 300 ms after it (release
// lands at the end of the file). Writes <out>/index.json for scripts/ear-bench.ts. Needs uv.
//
//   bun scripts/ear-corpus.ts [out-dir]            developer commands
//   bun scripts/ear-corpus.ts [out-dir] --named    the recorder's sentences, full of names (src/labs/ear/sentences.ts)
//   bun scripts/ear-corpus.ts [out-dir] --heldout  words no session holds (src/labs/ear/heldout.ts)
//   ... --other-voices                             two voices the lexicon's probe never uses
//   bun scripts/ear-corpus.ts [out-dir] --cleanup  spoken self-corrections and dictated lists, in two voices;
//                                                  the text is what a perfect cleanup writes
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

if (import.meta.main) {
  const named = process.argv.includes("--named");
  const heldout = process.argv.includes("--heldout");
  const cleanup = process.argv.includes("--cleanup");
  const voices = process.argv.includes("--other-voices") ? OTHER_VOICES : cleanup ? VOICES.filter(([n]) => n === "lessac" || n === "alan") : VOICES;
  const set = named ? "named" : heldout ? "heldout" : cleanup ? "cleanup" : "synthetic";
  const out = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? (set === "synthetic" ? "/tmp/t3ven-ear-corpus" : `/tmp/t3ven-ear-corpus-${set}`);
  const source = named ? NAMED : heldout ? HELD_OUT_SENTENCES : cleanup ? CLEANUP : SENTENCES.map((text, i) => ({ id: `cmd-${i}`, text, say: text }));
  const lines = source.map(({ id, text, say }) => ({ id, text, say: say ?? text }));
  mkdirSync(out, { recursive: true });
  const jobs = voices.flatMap((voice) => lines.map((l, i) => ({ voice, text: l.say, out: join(out, `${voice[0]}-${String(i).padStart(2, "0")}.wav`), id: l.id, ref: l.text })));
  await say(jobs);
  const index = jobs.map((j) => ({ file: j.out, id: j.id, set, voice: j.voice[0], text: j.ref, seconds: (statSync(j.out).size - 44) / 32000 }));
  writeFileSync(join(out, "index.json"), JSON.stringify(index, null, 1));
  console.log(`${index.length} clips in ${out}`);
}
