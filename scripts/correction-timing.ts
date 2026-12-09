#!/usr/bin/env bun
// Times the pieces of one correction, to find where the time goes (docs/EAR.md, Correction timing).
// Four kinds of sample, started in turn every --every-s seconds, so drift over the run hits each
// the same:
//
//   cli-low       the ear's own command (ear/revise.ts), primed, asked 10 s later
//   cli-low-idle  the same, asked 15 minutes later, as a take long after the last one is
//   cli-default   the same command without --effort
//   api           one streamed request straight to the endpoint the CLI is configured for
//                 (ANTHROPIC_BASE_URL and its token, from the login shell), no CLI
//
// Each CLI sample notes the process's first output and its primed turn after spawn, then the first
// text and the result after the question. The CLI runs with --include-partial-messages here, so the
// first text shows. Public sentences only (src/labs/ear/sentences.ts); it writes times and token
// counts, never text.
//
//   bun scripts/correction-timing.ts run --minutes 70 --out timing.jsonl
//   bun scripts/correction-timing.ts summary timing.jsonl
import { appendFileSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { claudeBin, claudeCommand, CLAUDE_MODEL_IDS, REVISION_SYSTEM, revisionPrompt } from "../ear/revise.ts";
import { asWords } from "../ear/hints.ts";
import { SENTENCES, SESSION } from "../src/labs/ear/sentences.ts";
import { vocabulary } from "../src/voice/vocabulary.ts";

const CELLS = ["cli-low", "cli-default", "api", "cli-low-idle"] as const;
type Cell = (typeof CELLS)[number];

interface Sample {
  cell: Cell;
  at: number;
  ok: boolean;
  /** Spawn to the process's first line of output, and to the end of its primed turn. */
  firstOutputMs?: number;
  readyMs?: number;
  idleMs?: number;
  /** Question to first text, and to the whole answer. */
  firstTextMs?: number;
  lastMs?: number;
  /** The CLI's own account of the turn: wall time, and time in API calls (it reports a running total, so the primed turn's is taken off). */
  cliMs?: number;
  cliApiMs?: number;
  inputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  outputTokens?: number;
}

const context = { vocabulary: asWords(vocabulary(SESSION)), recent: SESSION.activity.slice(0, 18) };
let next = 0;
const prompt = () => {
  const s = SENTENCES[next++ % SENTENCES.length]!;
  return revisionPrompt(s.say ?? s.text, context);
};
const now = () => performance.now();

type Event = { type?: string; subtype?: string; event?: { type?: string; delta?: { type?: string } }; duration_ms?: number; duration_api_ms?: number; is_error?: boolean; usage?: Usage };
type Usage = { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };

async function cli(cell: Cell, bin: string): Promise<Sample> {
  const args = claudeCommand(bin, { model: "haiku", effort: "low" });
  const command = cell === "cli-default" ? args.filter((a, i) => a !== "--effort" && args[i - 1] !== "--effort") : args;
  const t0 = now();
  const p = Bun.spawn([...command, "--include-partial-messages"], { stdin: "pipe", stdout: "pipe", stderr: "ignore", cwd: "/tmp" });
  const reader = p.stdout.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let firstOutputMs: number | undefined;
  async function nextEvent(): Promise<Event> {
    for (;;) {
      const nl = buf.indexOf("\n");
      if (nl >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        try {
          return JSON.parse(line) as Event;
        } catch {
          continue;
        }
      }
      const { value, done } = await reader.read();
      if (done) throw new Error("claude exited");
      firstOutputMs ??= now() - t0;
      buf += decoder.decode(value);
    }
  }
  const send = (text: string) => {
    p.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: text } }) + "\n");
    p.stdin.flush();
  };
  try {
    send(revisionPrompt("okay", { vocabulary: [], recent: [] }));
    let primed = await nextEvent();
    while (primed.type !== "result") primed = await nextEvent();
    const readyMs = now() - t0;
    const idleMs = cell === "cli-low-idle" ? 15 * 60_000 : 10_000;
    await Bun.sleep(idleMs);
    const a = now();
    send(prompt());
    let firstTextMs: number | undefined;
    for (;;) {
      const e = await nextEvent();
      if (e.type === "stream_event" && e.event?.type === "content_block_delta" && e.event.delta?.type === "text_delta") firstTextMs ??= now() - a;
      if (e.type !== "result") continue;
      const u = e.usage ?? {};
      return {
        cell, at: Date.now(), ok: !e.is_error, firstOutputMs, readyMs, idleMs, firstTextMs, lastMs: now() - a, cliMs: e.duration_ms, cliApiMs: (e.duration_api_ms ?? 0) - (primed.duration_api_ms ?? 0),
        inputTokens: u.input_tokens, cacheReadTokens: u.cache_read_input_tokens, cacheWriteTokens: u.cache_creation_input_tokens, outputTokens: u.output_tokens,
      };
    }
  } finally {
    p.kill();
  }
}

async function api(): Promise<Sample> {
  const base = process.env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com";
  const token = process.env.ANTHROPIC_AUTH_TOKEN ?? process.env.ANTHROPIC_API_KEY;
  if (!token) throw new Error("no ANTHROPIC_AUTH_TOKEN or ANTHROPIC_API_KEY in this environment");
  const a = now();
  const res = await fetch(`${base.replace(/\/+$/, "")}/v1/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "x-api-key": token, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: CLAUDE_MODEL_IDS.haiku, max_tokens: 400, system: REVISION_SYSTEM, stream: true, messages: [{ role: "user", content: prompt() }] }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok || !res.body) return { cell: "api", at: Date.now(), ok: false };
  let firstTextMs: number | undefined;
  const usage: Usage = {};
  let buf = "";
  const decoder = new TextDecoder();
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk);
    for (let nl = buf.indexOf("\n"); nl >= 0; nl = buf.indexOf("\n")) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith("data:")) continue;
      const e = JSON.parse(line.slice(5)) as { type?: string; delta?: { type?: string }; message?: { usage?: Usage }; usage?: Usage };
      if (e.type === "content_block_delta" && e.delta?.type === "text_delta") firstTextMs ??= now() - a;
      Object.assign(usage, e.message?.usage, e.usage);
      if (e.type === "message_stop") {
        return { cell: "api", at: Date.now(), ok: true, firstTextMs, lastMs: now() - a, inputTokens: usage.input_tokens, cacheReadTokens: usage.cache_read_input_tokens, cacheWriteTokens: usage.cache_creation_input_tokens, outputTokens: usage.output_tokens };
      }
    }
  }
  return { cell: "api", at: Date.now(), ok: false };
}

const quantile = (xs: number[], p: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))]! : NaN);
const dist = (xs: number[]) => (xs.length ? `${Math.round(quantile(xs, 0.5))} / ${Math.round(quantile(xs, 0.9))} / ${Math.round(Math.min(...xs))}-${Math.round(Math.max(...xs))}` : "-");

function summary(file: string) {
  const all = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Sample);
  const span = all.length ? `${new Date(Math.min(...all.map((s) => s.at))).toISOString()} to ${new Date(Math.max(...all.map((s) => s.at))).toISOString()}` : "no samples";
  console.log(`${all.length} samples, ${span}. Each cell: p50 / p90 / min-max in ms.\n`);
  console.log("| Kind | n (failed) | Spawn to first output | Spawn to primed | Question to first text | Question to answer | CLI's API time | Under 1.5 s | Tokens in (cached) / out, median |");
  console.log("|---|---|---|---|---|---|---|---|---|");
  for (const cell of CELLS) {
    const s = all.filter((x) => x.cell === cell);
    const ok = s.filter((x) => x.ok);
    const pick = (k: keyof Sample) => ok.map((x) => x[k]).filter((v): v is number => typeof v === "number");
    const last = pick("lastMs");
    const tok = `${quantile(pick("inputTokens"), 0.5)} (${quantile(pick("cacheReadTokens"), 0.5)}) / ${quantile(pick("outputTokens"), 0.5)}`;
    console.log(`| ${cell} | ${ok.length} (${s.length - ok.length}) | ${dist(pick("firstOutputMs"))} | ${dist(pick("readyMs"))} | ${dist(pick("firstTextMs"))} | ${dist(last)} | ${dist(pick("cliApiMs"))} | ${last.filter((m) => m < 1500).length} of ${s.length} | ${tok} |`);
  }
}

const { values, positionals } = parseArgs({ allowPositionals: true, options: { minutes: { type: "string", default: "70" }, "every-s": { type: "string", default: "30" }, out: { type: "string" } } });
if (positionals[0] === "summary") summary(positionals[1]!);
else if (positionals[0] === "run" && values.out) {
  const bin = claudeBin();
  if (!bin) throw new Error("no claude CLI");
  const out = values.out;
  const end = Date.now() + Number(values.minutes) * 60_000;
  const running: Promise<void>[] = [];
  for (let i = 0; Date.now() < end; i++) {
    const cell = CELLS[i % CELLS.length]!;
    running.push(
      (cell === "api" ? api() : cli(cell, bin))
        .catch((): Sample => ({ cell, at: Date.now(), ok: false }))
        .then((s) => appendFileSync(out, JSON.stringify(s) + "\n")),
    );
    await Bun.sleep(Number(values["every-s"]) * 1000);
  }
  await Promise.all(running);
  summary(out);
} else {
  console.error("bun scripts/correction-timing.ts run --minutes 70 --out timing.jsonl | summary timing.jsonl");
  process.exit(2);
}
