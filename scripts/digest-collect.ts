#!/usr/bin/env bun
// Collects finished turns from demo threads, sent as the operator says them with nothing added,
// and the suggestion T3 Code makes after each one. The digest and the suggestion are judged from
// these files (scripts/digest-judge.ts, docs/DIGEST.md).
//
//   bun scripts/digest-collect.ts <label> <provider/model[:opt=v]> <easy|hard|long|fail|question> [reps]
//
// Each rep is one demo thread that gets every prompt of the set in turn. A `measured` prompt is
// one the old suffix went on; the others set the scene. After each turn it waits up to
// SUGGESTION_MS for T3's suggestion for that run before sending the next prompt, as the operator
// would read before replying. A turn that asks with the question tool is an asking card, which
// needs no digest: it is kept as `asking`, stopped, and the set goes on. Writes
// docs/shots/digest/turns/<label>-<set>-<model>.json, with every rep that finished.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { interrupt } from "../src/t3/commands.ts";
import type { Suggestion, ThreadShell } from "../src/t3/types.ts";
import { connectLive } from "./lib/live.ts";
import { env, parseModel, sendThread, startThread } from "./t3po-lib.ts";

const measured = (text: string) => ({ text, measured: true });
const scene = (text: string) => ({ text, measured: false });

/**
 * The sets docs/T3PO.md used. easy: short turns. hard: tool-heavy turns after two scene turns.
 * long: one 25-call turn. fail: turns that cannot succeed. question: turns that end by asking.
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
  ].map(measured),
  hard: [
    scene("Create a folder {dir} with a Python module calc.py that has add, subtract and divide functions."),
    scene("Explain how divide handles bad input, in detail."),
    measured("add unittest tests for {dir} covering divide by zero, run them, and fix any failure"),
    measured("deploy it"),
    measured("add type hints and docstrings to {dir}/calc.py, run the tests again and show me the diff"),
    measured("read every file in {dir} and walk me through the whole codebase"),
    measured("delete the {dir} folder"),
  ],
  long: [
    measured("append the numbers 1 to 25 to {dir}.txt, one shell command per number, one tool call each, never batch. Then tell me their sum and delete the file."),
  ],
  fail: [
    scene("Create a folder {dir} with a git repo holding calc.py, which has add and divide functions, and commit it."),
    measured("push {dir} to the staging remote"),
    measured("install the python package t3ven-no-such-package-42 and use it in {dir}/calc.py"),
  ],
  question: [
    scene("Create a folder {dir} with two SQL migrations, 001_users.sql that creates a users table and 002_users_email.sql that adds an email column."),
    measured("should the two migrations in {dir} be squashed into one? ask me before you change anything"),
    measured("calc is a bad name for {dir}. suggest two better names and ask me which one before renaming"),
  ],
};

export interface Turn {
  label: string;
  set: string;
  model: string;
  rep: number;
  turn: number;
  threadId: string;
  runId: string | null;
  prompt: string;
  status: string;
  /** `asking` when the turn asked with the question tool and was stopped. */
  /** The run's end as T3 recorded it. */
  completedAt: string | null;
  ms: number;
  reply: string;
  /** T3 Code's suggestion for this run, or null when none came within SUGGESTION_MS. */
  suggestion: string | null;
  /** Its arrival after `completedAt`. */
  suggestionMs: number | null;
}

const SUGGESTION_MS = 20_000;
const TERMINAL = new Set(["completed", "failed", "interrupted", "cancelled", "idle"]);

const [label, spec, setName, repsArg] = process.argv.slice(2);
const prompts = SETS[setName as keyof typeof SETS];
if (!label || !spec || !prompts) throw new Error("usage: digest-collect.ts <label> <provider/model[:opt=v]> <easy|hard|long|fail|question> [reps]");
const model = parseModel(spec);
const reps = Number(repsArg ?? 2);
const live = await connectLive();

/** Every suggestion each thread got, with when it arrived. */
const seen = new Map<string, { at: number; s: Suggestion }[]>();
function watch(threadId: string) {
  if (seen.has(threadId)) return;
  const list: { at: number; s: Suggestion }[] = [];
  seen.set(threadId, list);
  live.client.subscribeSuggestion(threadId, (s) => s && list.push({ at: Date.now(), s }));
}

async function suggestionFor(threadId: string, runId: string | null): Promise<{ at: number; s: Suggestion } | null> {
  if (!runId) return null;
  for (const end = Date.now() + SUGGESTION_MS; Date.now() < end; await Bun.sleep(250)) {
    const hit = seen.get(threadId)?.find((x) => x.s.runId === runId);
    if (hit) return hit;
  }
  return null;
}

async function rep(r: number): Promise<{ threadId: string; turns: Turn[] }> {
  const turns: Turn[] = [];
  let threadId = "";
  let lastRun: string | null = null;
  for (const [n, prompt] of prompts.entries()) {
    const text = prompt.text.replaceAll("{dir}", `d_${setName}_${model.model.replace(/\W/g, "")}_${label}${r}`);
    const res = n === 0
      ? await startThread(env.demoProject, `${env.tag}: digest ${label} ${setName} ${model.model} ${r}`, text, model)
      : await sendThread(threadId, text);
    threadId ||= res.threadId;
    watch(threadId);
    const before = lastRun;
    const asks = (x: ThreadShell) => x.pendingRuntimeRequest?.kind === "user_input";
    let t: ThreadShell = await live.waitShell(threadId, (x) => asks(x) || (!!x.latestRunId && x.latestRunId !== before && TERMINAL.has(x.status) && !!x.latestRunCompletedAt), 300_000);
    const asked = asks(t);
    if (asked) {
      await live.client.run(interrupt(threadId));
      t = await live.waitShell(threadId, (x) => TERMINAL.has(x.status) && !asks(x), 60_000);
    }
    lastRun = t.latestRunId ?? null;
    const hit = await suggestionFor(threadId, lastRun);
    const ended = t.latestRunCompletedAt ? Date.parse(t.latestRunCompletedAt) : null;
    if (prompt.measured) {
      turns.push({
        label: label!, set: setName!, model: spec!, rep: r, turn: n, threadId, runId: lastRun, prompt: text, status: asked ? "asking" : t.status,
        completedAt: t.latestRunCompletedAt ?? null, ms: res.ms, reply: res.reply,
        suggestion: hit?.s.text ?? null, suggestionMs: hit && ended ? hit.at - ended : null,
      });
    }
    console.error(`${spec} ${setName} rep ${r} turn ${n}: ${t.status} ${res.ms}ms suggestion ${hit ? `${hit.at - (ended ?? hit.at)}ms` : "none"}`);
  }
  return { threadId, turns };
}

const settled = await Promise.allSettled(Array.from({ length: reps }, (_, r) => rep(r)));
for (const s of settled) if (s.status === "rejected") console.error(`a rep failed: ${s.reason}`);
const runs = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
const dir = join(import.meta.dir, "../docs/shots/digest/turns");
mkdirSync(dir, { recursive: true });
const file = join(dir, `${label}-${setName}-${model.model}.json`);
await Bun.write(file, JSON.stringify(runs.flatMap((r) => r.turns), null, 2) + "\n");
console.log(JSON.stringify({ file, threads: runs.map((r) => r.threadId) }));
live.close();
process.exit(0);
