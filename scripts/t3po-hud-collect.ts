// Collects real replies to glasses-style messages for the HUD digest fixtures.
//   bun scripts/t3po-hud-collect.ts <label> <provider/model[:opt=v]> <easy|hard|long|fail|question> [reps] [--v1]
// `--v1` sends the first suffix, without NEXT, as a same-day control. `--dir <x>` adds x to
// each folder name, for a rerun that must not meet folders an earlier run left behind.
// Each rep is one demo thread that gets every prompt of the set in turn. A prompt marked
// `glasses` carries HUD_SUFFIX; the others stand for turns typed at the desk.
// Concurrent threads share the demo folder, so `{dir}` names one folder per thread.
// Writes src/t3po/fixtures/hud-<label>-<set>-<model>.json. Prints the thread ids to archive.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { HUD_SUFFIX, OLD_HUD_SUFFIXES } from "../src/t3po/hud.ts";
import { env, parseModel, sendThread, startThread } from "./t3po-lib.ts";

const glasses = (text: string) => ({ text, glasses: true });
const desk = (text: string) => ({ text, glasses: false });

/**
 * easy: short glasses turns. hard: tool-heavy turns after desk history. long: one 25-call turn.
 * fail: turns that cannot succeed. question: turns that should end by asking the operator.
 */
export const SETS = {
  easy: [
    "what files are in this folder",
    "create notes.md with three short ideas for a weekend side project",
    "how do I undo my last git commit but keep the changes",
    "write a python script fib.py that prints the first ten fibonacci numbers, then run it",
    "is anything in this folder broken or half finished",
    "rename notes.md to ideas.md and tell me what it says",
    "explain what a race condition is",
    "delete fib.py and ideas.md, then list what is left",
  ].map(glasses),
  hard: [
    desk("Create a folder {dir} with a Python module calc.py that has add, subtract and divide functions."),
    desk("Explain how divide handles bad input, in detail."),
    glasses("add unittest tests for {dir} covering divide by zero, run them, and fix any failure"),
    glasses("deploy it"),
    glasses("add type hints and docstrings to {dir}/calc.py, run the tests again and show me the diff"),
    glasses("read every file in {dir} and walk me through the whole codebase"),
    glasses("delete the {dir} folder"),
  ],
  long: [
    glasses("append the numbers 1 to 25 to {dir}.txt, one shell command per number, one tool call each, never batch. Then tell me their sum and delete the file."),
  ],
  fail: [
    desk("Create a folder {dir} with a git repo holding calc.py, which has add and divide functions, and commit it."),
    glasses("push {dir} to the staging remote"),
    glasses("install the python package t3ven-no-such-package-42 and use it in {dir}/calc.py"),
  ],
  question: [
    desk("Create a folder {dir} with two SQL migrations, 001_users.sql that creates a users table and 002_users_email.sql that adds an email column."),
    glasses("should the two migrations in {dir} be squashed into one? ask me before you change anything"),
    glasses("calc is a bad name for {dir}. suggest two better names and ask me which one before renaming"),
  ],
};

export interface Sample {
  label: string;
  set: string;
  model: string;
  rep: number;
  turn: number;
  prompt: string;
  suffix: string;
  status: string;
  ms: number;
  reply: string;
}

const dirAt = process.argv.indexOf("--dir");
const dirTag = dirAt >= 0 ? process.argv[dirAt + 1]! : "";
const [label, spec, setName, repsArg] = process.argv.slice(2).filter((a, i, all) => a !== "--v1" && a !== "--dir" && all[i - 1] !== "--dir");
const suffix = process.argv.includes("--v1") ? OLD_HUD_SUFFIXES.at(-1)! : HUD_SUFFIX;
const prompts = SETS[setName as keyof typeof SETS];
if (!label || !spec || !prompts) throw new Error("usage: t3po-hud-collect.ts <label> <provider/model[:opt=v]> <easy|hard|long> [reps]");
const model = parseModel(spec!);
const reps = Number(repsArg ?? 2);

async function rep(r: number): Promise<{ threadId: string; samples: Sample[] }> {
  const samples: Sample[] = [];
  let threadId = "";
  for (const [turn, prompt] of prompts.entries()) {
    const asked = prompt.text.replaceAll("{dir}", `calc_${model.model.replace(/\W/g, "")}_${dirTag}${r}`);
    const text = prompt.glasses ? asked + suffix : asked;
    const res = turn === 0
      ? await startThread(env.demoProject, `${env.tag}: hud ${label} ${setName} ${model.model} ${r}`, text, model)
      : await sendThread(threadId, text);
    threadId ||= res.threadId;
    if (prompt.glasses)
      samples.push({ label: label!, set: setName!, model: spec!, rep: r, turn, prompt: asked, suffix, status: res.status, ms: res.ms, reply: res.reply });
    console.error(`${spec} rep ${r} turn ${turn}: ${res.status} ${res.ms}ms`);
  }
  return { threadId, samples };
}

const runs = await Promise.all(Array.from({ length: reps }, (_, r) => rep(r)));
const dir = join(import.meta.dir, "../src/t3po/fixtures");
mkdirSync(dir, { recursive: true });
const file = join(dir, `hud-${label}-${setName}-${model.model}.json`);
await Bun.write(file, JSON.stringify(runs.flatMap((r) => r.samples), null, 2) + "\n");
console.log(JSON.stringify({ file, threads: runs.map((r) => r.threadId) }));
