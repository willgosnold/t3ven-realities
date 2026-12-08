#!/usr/bin/env bun
// The evidence behind docs/DIGEST.md, from the turns scripts/digest-collect.ts saved.
//
//   bun scripts/digest-eval.ts candidates   # first lines, Haiku and Sonnet digests, and the choices lab, per turn
//   bun scripts/digest-eval.ts judge        # a fresh blind Claude Opus 5.5 call per question
//   bun scripts/digest-eval.ts report       # the tables
//
// Files go to docs/shots/digest/: candidates.json, judged.json. Each step skips what is done, so
// a rerun picks up where one stopped. The judge never sees a model's name or which source wrote a
// candidate: digests are shuffled under letters, and the key stays in candidates.json.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE_MODEL_IDS, claudeBin } from "../ear/revise.ts";
import { claudeSummarize, writeDigest } from "../digest/model.ts";
import { DIGEST_DEFAULT_EFFORT } from "../src/digest/client.ts";
import { DIGEST_SYSTEM, digestPrompt, type TurnInput } from "../digest/prompt.ts";
import { acceptDigest, DIGEST_CHARS, freeDigest } from "../src/digest/digest.ts";
import { grid } from "../src/hud/page.ts";
import { stripMarkdown, wrap } from "../src/hud/text.ts";
import { G2 } from "../src/surface/profile.ts";
import type { Turn } from "./digest-collect.ts";

const DIR = join(import.meta.dir, "../docs/shots/digest");
const CANDIDATES = join(DIR, "candidates.json");
const JUDGED = join(DIR, "judged.json");
const bin = claudeBin();

interface Candidate {
  key: string;
  turn: Turn;
  /** The card's lines without a digest: the reply's first four screen lines. */
  first: string[];
  free: "fits" | "block" | null;
  haiku: { lines: string[] | null; raw: string; calls: number; ms: number };
  sonnet: { lines: string[] | null; raw: string; calls: number; ms: number };
  /** The choices lab, on Haiku: lines and up to three choices the reply offers. */
  lab: { lines: string[] | null; choices: string[]; raw: string; ms: number } | null;
  /** Letters A to C for first, haiku and sonnet, shuffled per turn. */
  order: ("first" | "haiku" | "sonnet")[];
}

interface Judged {
  key: string;
  digest: Record<string, { happened: boolean; act: boolean }> | null;
  suggestion: { sendable: boolean } | null;
  choices: { faithful: boolean; sendable: boolean }[] | null;
}

const turns = (): Turn[] =>
  readdirSync(join(DIR, "turns"))
    .filter((f) => f.endsWith(".json"))
    .flatMap((f) => JSON.parse(readFileSync(join(DIR, "turns", f), "utf8")) as Turn[])
    .filter((t) => t.status !== "asking" && t.reply.trim());

const keyOf = (t: Turn) => `${t.model}|${t.set}|${t.rep}|${t.turn}`;
const firstLines = (reply: string) => wrap(stripMarkdown(reply), grid(G2).body.width).filter((l) => l.trim()).slice(0, 4);

/** A seeded shuffle, so a rerun gives each turn the same letters. */
function shuffle<T>(xs: T[], seed: string): T[] {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    const j = h % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

async function load<T>(file: string): Promise<T[]> {
  return existsSync(file) ? (JSON.parse(await Bun.file(file).text()) as T[]) : [];
}

/** Runs `f` over `xs`, `n` at a time, saving after each. */
async function pool<T>(xs: T[], n: number, f: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < xs.length) await f(xs[i++]!);
  }));
}

/** One `claude -p` call with a system prompt, no tools and no session. Returns the text. */
async function ask(model: string, system: string, prompt: string, effort = "low"): Promise<string> {
  const p = Bun.spawn(
    [bin!, "-p", "--model", model, "--effort", effort, "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--disable-slash-commands", "--setting-sources", "", "--system-prompt", system, "--output-format", "json"],
    { stdin: new Blob([prompt]), stdout: "pipe", stderr: "pipe", cwd: "/tmp" },
  );
  const out = await new Response(p.stdout).text();
  await p.exited;
  const j = JSON.parse(out) as { result?: string; is_error?: boolean };
  if (j.is_error || typeof j.result !== "string") throw new Error(`claude failed: ${out.slice(0, 200)}`);
  return j.result;
}

// ---- The choices lab ----

const LAB_SYSTEM = `${DIGEST_SYSTEM.replace("Output the lines and nothing else.", "")} Then, only if the reply itself asks the developer to choose or offers them next steps, add a line CHOICES: and under it up to 3 lines, each a reply the developer could send back, in the agent's own words, at most ${DIGEST_CHARS} characters. Never invent a choice the reply does not offer. Without such an offer, write no CHOICES line. Output nothing else.`;

function parseLab(raw: string): { lines: string[] | null; choices: string[] } {
  const [head, tail] = raw.split(/^\s*CHOICES:\s*$/m);
  const choices = (tail ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const ok = choices.length <= 3 && choices.every((c) => /^[\x20-\x7e]+$/.test(c) && c.length <= DIGEST_CHARS);
  return { lines: acceptDigest(head ?? ""), choices: ok ? choices : [] };
}

async function candidates() {
  if (!bin) throw new Error("no claude CLI");
  const done = await load<Candidate>(CANDIDATES);
  const have = new Set(done.map((c) => c.key));
  const todo = turns().filter((t) => !have.has(keyOf(t)));
  const summarize = claudeSummarize(bin, "/tmp/t3ven-digest-eval");
  console.error(`${todo.length} turns to digest, ${done.length} done`);
  await pool(todo, 4, async (t) => {
    const input: TurnInput = { request: t.prompt, status: t.status === "failed" ? "failed" : "completed", reply: t.reply };
    const timed = async (m: "haiku" | "sonnet") => {
      const t0 = performance.now();
      const out = await writeDigest(summarize, input, m, DIGEST_DEFAULT_EFFORT).catch(() => ({ lines: null, calls: 0 }));
      return { lines: out.lines, raw: out.lines?.join("\n") ?? "", calls: out.calls, ms: Math.round(performance.now() - t0) };
    };
    const free = freeDigest(t.reply);
    const haiku = await timed("haiku");
    const sonnet = await timed("sonnet");
    const t0 = performance.now();
    const labRaw = await ask(CLAUDE_MODEL_IDS.haiku, LAB_SYSTEM, digestPrompt(input)).catch((e) => `ERROR ${String(e)}`);
    const lab = { ...parseLab(labRaw), raw: labRaw, ms: Math.round(performance.now() - t0) };
    done.push({ key: keyOf(t), turn: t, first: firstLines(t.reply), free: free?.source === "block" ? "block" : free ? "fits" : null, haiku, sonnet, lab, order: shuffle<"first" | "haiku" | "sonnet">(["first", "haiku", "sonnet"], keyOf(t)) });
    await Bun.write(CANDIDATES, JSON.stringify(done, null, 1) + "\n");
    console.error(`${done.length} ${keyOf(t)} haiku ${haiku.ms}ms ${haiku.lines ? "ok" : "REJECTED"} sonnet ${sonnet.ms}ms ${sonnet.lines ? "ok" : "REJECTED"} lab ${lab.choices.length} choices`);
  });
}

// ---- The blind judge ----

const JUDGE_MODEL = "claude-opus-5-5";

/** What a card shows for each source: a free digest when there is one, else the model's, else first lines. */
function shown(c: Candidate, source: "first" | "haiku" | "sonnet"): string[] {
  if (source === "first") return c.first;
  const free = freeDigest(c.turn.reply);
  if (free) return free.lines;
  return c[source].lines ?? c.first;
}

const DIGEST_JUDGE = `You judge summaries shown on smart glasses to a developer when one of their coding agents stops. You see what the developer asked, the agent's full reply, and candidate summaries A, B and C. For each candidate, answer two questions from the developer's point of view, reading only that candidate: happened: does it tell them what happened (the outcome, or that it failed and why)? act: does it tell them correctly whether they must act now, and on what (a question to answer, a choice to make, a step left for them), or make it clear nothing is needed? A candidate that is wrong about the reply fails both. Reply with JSON only: {"A":{"happened":true,"act":false},"B":{...},"C":{...}}`;

const SUGGEST_JUDGE = `You judge a suggested next message for a developer who reads their coding agent's reply on smart glasses and can send the suggestion with one tap. You see what they asked, the agent's full reply, and the suggestion. sendable: could they tap it as written and the agent would get a clear instruction that fits this moment, with no value, name or fact they would have to supply or that the reply does not support? Reply with JSON only: {"sendable":true}`;

const CHOICES_JUDGE = `You judge reply buttons shown on smart glasses under a coding agent's reply. You see what the developer asked, the agent's full reply, and the buttons. For each button: faithful: is it a choice or next step the agent's own reply offers the developer, close to the agent's own words, not invented? sendable: could the developer tap it as written and the agent would know exactly what to do? Reply with JSON only: [{"faithful":true,"sendable":true}, ...] in the buttons' order.`;

const context = (t: Turn) => `<request>\n${t.prompt}\n</request>\n<reply>\n${t.reply}\n</reply>`;
const parse = <T>(raw: string): T => JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, "").trim()) as T;

async function judge() {
  if (!bin) throw new Error("no claude CLI");
  const cands = await load<Candidate>(CANDIDATES);
  const done = await load<Judged>(JUDGED);
  const have = new Set(done.map((j) => j.key));
  const todo = cands.filter((c) => !have.has(c.key));
  console.error(`${todo.length} turns to judge`);
  await pool(todo, 4, async (c) => {
    const letters = ["A", "B", "C"];
    const listing = c.order.map((s, i) => `${letters[i]}:\n${shown(c, s).join("\n")}`).join("\n\n");
    const d = await ask(JUDGE_MODEL, DIGEST_JUDGE, `${context(c.turn)}\n\n${listing}`, "medium").then(parse<Record<string, { happened: boolean; act: boolean }>>).catch(() => null);
    const digest = d ? Object.fromEntries(c.order.map((s, i) => [s, d[letters[i]!]!])) : null;
    const suggestion = c.turn.suggestion
      ? await ask(JUDGE_MODEL, SUGGEST_JUDGE, `${context(c.turn)}\n\n<suggestion>${c.turn.suggestion}</suggestion>`, "medium").then(parse<{ sendable: boolean }>).catch(() => null)
      : null;
    const choices = c.lab?.choices.length
      ? await ask(JUDGE_MODEL, CHOICES_JUDGE, `${context(c.turn)}\n\n<buttons>\n${c.lab.choices.join("\n")}\n</buttons>`, "medium").then(parse<{ faithful: boolean; sendable: boolean }[]>).catch(() => null)
      : null;
    done.push({ key: c.key, digest, suggestion, choices });
    await Bun.write(JUDGED, JSON.stringify(done, null, 1) + "\n");
    console.error(`${done.length} ${c.key} ${digest ? "judged" : "JUDGE FAILED"}`);
  });
}

// ---- The tables ----

const pct = (a: number, b: number) => (b ? `${a}/${b} (${Math.round((100 * a) / b)}%)` : "-");
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)]! : NaN);
const MODELS = ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5", "gpt-6.1-terra"];
const SETS = ["easy", "hard", "long", "fail", "question"];

async function report() {
  const cands = new Map((await load<Candidate>(CANDIDATES)).map((c) => [c.key, c]));
  const judged = (await load<Judged>(JUDGED)).filter((j) => cands.has(j.key));
  const both = (j: Judged, s: string) => !!j.digest?.[s]?.happened && !!j.digest?.[s]?.act;

  console.log("## Digest against first lines (both questions yes)\n");
  console.log("| Turns | n | First lines | Haiku digest | Sonnet digest |\n|---|---|---|---|---|");
  const rows: [string, (c: Candidate) => boolean][] = [
    ["All", () => true],
    ["Need a model (no fit, no block)", (c) => !c.free],
    ...SETS.map((s): [string, (c: Candidate) => boolean] => [`${s}, need a model`, (c) => !c.free && c.turn.set === s]),
  ];
  for (const [name, keep] of rows) {
    const js = judged.filter((j) => j.digest && keep(cands.get(j.key)!));
    console.log(`| ${name} | ${js.length} | ${pct(js.filter((j) => both(j, "first")).length, js.length)} | ${pct(js.filter((j) => both(j, "haiku")).length, js.length)} | ${pct(js.filter((j) => both(j, "sonnet")).length, js.length)} |`);
  }
  for (const q of ["happened", "act"] as const) {
    const js = judged.filter((j) => j.digest && !cands.get(j.key)!.free);
    const n = (s: string) => js.filter((j) => j.digest![s]![q]).length;
    console.log(`| ${q} only, need a model | ${js.length} | ${pct(n("first"), js.length)} | ${pct(n("haiku"), js.length)} | ${pct(n("sonnet"), js.length)} |`);
  }
  const all = [...cands.values()];
  const need = all.filter((c) => !c.free);
  console.log(`\nFree: ${all.length - need.length} of ${all.length} turns (${all.filter((c) => c.free === "fits").length} fit).`);
  for (const m of ["haiku", "sonnet"] as const) {
    const ms = need.map((c) => c[m].ms);
    console.log(`${m}: rejected ${need.filter((c) => !c[m].lines).length} of ${need.length}; call median ${median(ms)} ms, worst ${Math.max(...ms)} ms`);
  }

  console.log("\n## T3 Code's suggestion, no suffix\n");
  console.log("| Model | " + SETS.join(" | ") + " | Present | Sendable | Delay median / worst |\n|---|" + SETS.map(() => "---|").join("") + "---|---|---|");
  for (const m of MODELS) {
    const cs = all.filter((c) => c.turn.model.endsWith(m));
    const cell = (s: string) => {
      const x = cs.filter((c) => c.turn.set === s);
      return `${x.filter((c) => c.turn.suggestion).length}/${x.length}`;
    };
    const present = cs.filter((c) => c.turn.suggestion);
    const js = judged.filter((j) => j.suggestion && cands.get(j.key)!.turn.model.endsWith(m));
    const delays = present.map((c) => c.turn.suggestionMs!).filter((x) => x !== null);
    console.log(`| ${m} | ${SETS.map(cell).join(" | ")} | ${pct(present.length, cs.length)} | ${pct(js.filter((j) => j.suggestion!.sendable).length, js.length)} | ${median(delays)} / ${Math.max(...delays)} ms |`);
  }

  console.log("\n## The choices lab (Haiku)\n");
  const withChoices = judged.filter((j) => j.choices?.length);
  const flat = withChoices.flatMap((j) => j.choices!);
  console.log(`Turns with choices: ${withChoices.length} of ${judged.length}. Choices: ${flat.length}. Faithful: ${pct(flat.filter((c) => c.faithful).length, flat.length)}. Faithful and sendable: ${pct(flat.filter((c) => c.faithful && c.sendable).length, flat.length)}.`);
  for (const s of SETS) {
    const x = withChoices.filter((j) => cands.get(j.key)!.turn.set === s).flatMap((j) => j.choices!);
    console.log(`- ${s}: ${pct(x.filter((c) => c.faithful && c.sendable).length, x.length)}`);
  }
  const silent = all.filter((c) => !c.turn.suggestion && (c.turn.set === "fail" || c.turn.set === "question"));
  console.log(`Where T3 was silent on fail and question turns (${silent.length}), the lab offered choices on ${silent.filter((c) => c.lab?.choices.length).length}.`);
}

const step = process.argv[2];
if (step === "candidates") await candidates();
else if (step === "judge") await judge();
else if (step === "report") await report();
else throw new Error("usage: digest-eval.ts candidates|judge|report");
