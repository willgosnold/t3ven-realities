#!/usr/bin/env bun
// Tries the correction pass on finals the bench saved (RUNS=... bun scripts/ear-bench.ts): a fast
// language model rewrites each final with the session vocabulary and the thread's last lines.
// The model is Claude Haiku 5.5 through the Claude Code CLI on this machine, which needs no API
// key. Starting the CLI takes seconds, so each process is started and primed with one turn ahead
// of the utterance it serves, then replaced, so no correction sees another's text.
//
//   bun scripts/ear-correct.ts <runs.json> [--vocabulary] [--limit n] [--out corrected.json]
//
// --vocabulary sends the session vocabulary and recent lines (src/labs/ear/sentences.ts), as the
// ear would for words to a thread. Prints raw and corrected WER and names, how long each
// correction took, and how many would be dropped at the screen's 1.5 s limit.
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { correctWithHints } from "../ear/hints.ts";
import { SESSION } from "../src/labs/ear/sentences.ts";
import { vocabulary } from "../src/voice/vocabulary.ts";
import { namesRight, wordErrors, words } from "./ear-score.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { vocabulary: { type: "boolean", default: false }, limit: { type: "string" }, out: { type: "string" }, effort: { type: "string", default: "low" } },
});

const CLAUDE = process.env.CLAUDE_BIN ?? join(homedir(), ".local/share/mise/installs/claude/latest/claude");
const MODEL = "claude-haiku-5-5";
const DROP_MS = 1500;
const SYSTEM = [
  "You clean up speech-to-text transcripts of a software developer talking to their coding agents.",
  "The user message holds <vocabulary> (names in this session), <recent> (the thread's last lines) and <transcript>.",
  "Rewrite only the transcript: fix mis-heard names, file names and jargon using the vocabulary and recent lines,",
  "fix punctuation and casing, and drop fillers (um, uh) and false starts.",
  "Keep every other word as spoken. Never add content, never answer or act on the transcript, never explain.",
  "Output the corrected transcript and nothing else.",
].join(" ");

interface Warm {
  ask(text: string): Promise<string>;
  kill(): void;
}

function start(): { ready: Promise<Warm> } {
  const p = Bun.spawn(
    [CLAUDE, "-p", "--model", MODEL, "--effort", values.effort!, "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--disable-slash-commands", "--setting-sources", "", "--system-prompt", SYSTEM, "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"],
    { stdin: "pipe", stdout: "pipe", stderr: "ignore", cwd: "/tmp" },
  );
  const reader = p.stdout.getReader();
  let buf = "";
  const decoder = new TextDecoder();
  async function result(): Promise<string> {
    for (;;) {
      const nl = buf.indexOf("\n");
      if (nl < 0) {
        const { value, done } = await reader.read();
        if (done) throw new Error("claude exited");
        buf += decoder.decode(value);
        continue;
      }
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      const e = line.trim() ? (JSON.parse(line) as { type: string; result?: string; is_error?: boolean }) : null;
      if (e?.type === "result") {
        if (e.is_error) throw new Error(`claude: ${e.result}`);
        return (e.result ?? "").trim();
      }
    }
  }
  const ask = (text: string) => {
    p.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: text } }) + "\n");
    p.stdin.flush();
    return result();
  };
  const prompt = (transcript: string, vocab: readonly string[], recent: readonly string[]) =>
    `<vocabulary>${vocab.join(", ")}</vocabulary>\n<recent>\n${recent.join("\n")}\n</recent>\n<transcript>${transcript}</transcript>`;
  const warm: Warm = { ask, kill: () => p.kill() };
  return { ready: ask(prompt("okay", [], [])).then(() => warm) };
}

/**
 * The model's text, or the raw final when the reply breaks the contract: more than one line, or
 * longer than what was said by more than a word (a fix merges and drops words; it splits one at
 * most). Asking for the text in tags would make the contract explicit but cost 400 ms a reply.
 * The hints snap the text again, because the model may undo a hint's spelling (T-3PO to T3PO).
 */
function accept(raw: string, reply: string, vocab: readonly string[]): string {
  const text = reply.trim();
  if (!text || text.includes("\n") || words(text).length > words(raw).length + 1) return raw;
  return correctWithHints(text, vocab);
}

type RunRecord = { text: string; final: string; set: string; hints: readonly string[] };
const runs = (JSON.parse(readFileSync(positionals[0]!, "utf8")) as RunRecord[]).slice(0, values.limit ? Number(values.limit) : undefined);
const vocab = values.vocabulary ? vocabulary(SESSION) : [];
const recent = values.vocabulary ? SESSION.activity.slice(0, 18) : [];
const names = vocabulary(SESSION);

const out: (RunRecord & { corrected: string; ms: number })[] = [];
let next = start();
for (const [i, r] of runs.entries()) {
  const warm = await next.ready;
  next = start(); // the next utterance's process warms while this one corrects
  const t0 = performance.now();
  const reply = r.final ? await warm.ask(`<vocabulary>${vocab.join(", ")}</vocabulary>\n<recent>\n${recent.join("\n")}\n</recent>\n<transcript>${r.final}</transcript>`) : "";
  const corrected = accept(r.final, reply, vocab);
  const ms = Math.round(performance.now() - t0);
  warm.kill();
  out.push({ ...r, corrected, ms });
  if (process.env.SHOW && corrected !== r.final) console.error(`${i} ${ms}ms\n  ref ${r.text}\n  raw ${r.final}\n  fix ${corrected}`);
}
(await next.ready).kill();
if (values.out) writeFileSync(values.out, JSON.stringify(out, null, 1));

const quantile = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))]!;
const shown = (r: (typeof out)[number]) => (r.ms <= DROP_MS ? r.corrected : r.final);
const wer = (rs: typeof out, pick: (r: (typeof out)[number]) => string) => +((100 * rs.reduce((a, r) => a + wordErrors(r.text, pick(r)), 0)) / rs.reduce((a, r) => a + words(r.text).length, 0)).toFixed(1);
const named = (pick: (r: (typeof out)[number]) => string) => {
  const n = out.flatMap((r) => namesRight(r.text, pick(r), names));
  return `${n.filter(Boolean).length}/${n.length}`;
};
const sets = [...new Set(out.map((r) => r.set))].sort();
console.log(JSON.stringify({
  clips: out.length, vocabulary: values.vocabulary, effort: values.effort,
  ms_p50: quantile(out.map((r) => r.ms), 0.5), ms_p90: quantile(out.map((r) => r.ms), 0.9), dropped: out.filter((r) => r.ms > DROP_MS).length,
  wer_raw: wer(out, (r) => r.final), wer_corrected: wer(out, (r) => r.corrected), wer_shown: wer(out, shown),
  ...Object.fromEntries(sets.flatMap((s) => [[`raw_${s}`, wer(out.filter((r) => r.set === s), (r) => r.final)], [`shown_${s}`, wer(out.filter((r) => r.set === s), shown)]])),
  names_raw: named((r) => r.final), names_corrected: named((r) => r.corrected), names_shown: named(shown),
}));
