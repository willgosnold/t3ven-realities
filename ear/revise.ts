// The correction pass: a fast language model rewrites a final with the session's vocabulary and
// the thread's last lines, fixing misheard names and jargon, punctuation and fillers. The model is
// the operator's pick (Claude Haiku 5.5 at low effort unless they change it on the phone page)
// through the Claude Code CLI on this machine, which needs no API key. Starting
// the CLI takes seconds, so one process waits, started and primed with a throwaway turn, for each
// next utterance, and is replaced after it, so no correction sees another's text. Measured in
// docs/EAR.md: names right 140 to 161 of 170, about 1 s a correction.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Word } from "../src/voice/lexicon.ts";
import type { Correction } from "../src/voice/earSettings.ts";
import { correctWithHints } from "./hints.ts";

export interface RevisionContext {
  /**
   * The session's hints, and the lexicon's words that sound close to the take. The model reads
   * the terms alone: told the aliases, it wrote them into other words (docs/EAR.md, Lexicon);
   * they serve only to snap its reply again.
   */
  vocabulary: readonly Word[];
  /** The destination thread's last lines, newest last. */
  recent: readonly string[];
}

export interface Reviser {
  /** The revised text, or null when the model broke the contract or failed. */
  revise(text: string, context: RevisionContext): Promise<string | null>;
  close(): void;
}

/** The CLI's name for each Claude model the operator can pick, here and in the digest service. */
export const CLAUDE_MODEL_IDS = { haiku: "claude-haiku-5-5", sonnet: "claude-sonnet-5-5", opus: "claude-opus-5-5" } as const;

export type On = Correction & { model: keyof typeof CLAUDE_MODEL_IDS };

export const REVISION_SYSTEM = [
  "You clean up speech-to-text transcripts of a software developer talking to their coding agents.",
  "The user message holds <vocabulary> (names in this session), <recent> (the thread's last lines) and <transcript>.",
  "Rewrite only the transcript: fix mis-heard names, file names and jargon using the vocabulary and recent lines,",
  "fix punctuation and casing, and drop fillers (um, uh) and false starts.",
  "Keep every other word as spoken. Never add content, never answer or act on the transcript, never explain.",
  "Output the corrected transcript and nothing else.",
].join(" ");

const wordCount = (s: string) => s.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length;

/**
 * The model's text, or null when the reply breaks the contract: empty, more than one line, or
 * longer than what was said by more than a word (a fix merges and drops words; it splits one at
 * most). Asking for the text in tags made the contract explicit but cost 400 ms a reply. The hints
 * snap the text again, because the model may undo a hint's spelling (T-3PO to T3PO).
 */
export function acceptRevision(raw: string, reply: string, vocabulary: readonly Word[]): string | null {
  const text = reply.trim();
  if (!text || text.includes("\n") || wordCount(text) > wordCount(raw) + 1) return null;
  return correctWithHints(text, vocabulary);
}

export const revisionPrompt = (text: string, { vocabulary, recent }: RevisionContext) =>
  `<vocabulary>${vocabulary.map((w) => w.term).join(", ")}</vocabulary>\n<recent>\n${recent.join("\n")}\n</recent>\n<transcript>${text}</transcript>`;

/** The CLI binary: CLAUDE_BIN, else the one on PATH, else the mise install. Null when there is none. */
export function claudeBin(): string | null {
  const found = [process.env.CLAUDE_BIN, Bun.which("claude"), join(homedir(), ".local/share/mise/installs/claude/latest/claude")].find((p) => p && existsSync(p));
  return found ?? null;
}

interface Warm {
  ask(text: string): Promise<string>;
  kill(): void;
}

/** The command a waiting process runs. scripts/correction-timing.ts times it. */
export const claudeCommand = (bin: string, { model, effort }: On) =>
  [bin, "-p", "--model", CLAUDE_MODEL_IDS[model], "--effort", effort, "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--disable-slash-commands", "--setting-sources", "", "--system-prompt", REVISION_SYSTEM, "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"];

function startClaude(bin: string, correction: On): Promise<Warm> {
  const p = Bun.spawn(claudeCommand(bin, correction), { stdin: "pipe", stdout: "pipe", stderr: "ignore", cwd: "/tmp" });
  const reader = p.stdout.getReader();
  const decoder = new TextDecoder();
  let buf = "";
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
      let e: { type?: string; result?: string; is_error?: boolean } | null = null;
      try {
        e = JSON.parse(line);
      } catch {}
      if (e?.type === "result") {
        if (e.is_error) throw new Error("claude returned an error");
        return e.result ?? "";
      }
    }
  }
  const ask = (text: string) => {
    p.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: text } }) + "\n");
    p.stdin.flush();
    return result();
  };
  const warm: Warm = { ask, kill: () => p.kill() };
  return ask(revisionPrompt("okay", { vocabulary: [], recent: [] })).then(
    () => warm,
    (e: unknown) => {
      p.kill();
      throw e;
    },
  );
}

/**
 * A reviser on the Claude Code CLI. A correction asked for while the next process still starts
 * (two utterances within a few seconds) waits for it, inside the caller's time limit.
 */
export function claudeReviser(bin: string, correction: On = { model: "haiku", effort: "low" }): Reviser {
  let closed = false;
  let warned = false;
  let next: Promise<Warm> | null = null;
  const spawnNext = () => {
    if (closed) return null;
    const p = startClaude(bin, correction);
    // A failed start is retried at the next revise. Say why once, so a missing login is not silent.
    p.catch((e: unknown) => {
      if (!warned) console.error(`ear: no corrections: ${e instanceof Error ? e.message : String(e)}. Is the Claude Code CLI logged in for this process?`);
      warned = true;
    });
    return p;
  };
  next = spawnNext();
  return {
    async revise(text, context) {
      const ready = next ?? spawnNext();
      next = spawnNext();
      let warm: Warm | null = null;
      try {
        warm = await ready!;
        return acceptRevision(text, await warm.ask(revisionPrompt(text, context)), context.vocabulary);
      } catch {
        return null;
      } finally {
        warm?.kill();
      }
    },
    close() {
      closed = true;
      void next?.then((w) => w.kill(), () => {});
    },
  };
}

/**
 * The reviser the ear holds: the operator's pick, changed while the ear runs. A change replaces
 * the waiting process, so it applies from the next utterance; one already correcting finishes on
 * the old model. Off holds none, and the ear sends finals as they are.
 */
export interface SwitchableReviser extends Reviser {
  current(): Correction;
  set(correction: Correction): void;
  /** Whether a model is on: false when Off or there is no CLI. */
  on(): boolean;
}

export function switchableReviser(bin: string | null, initial: Correction, make: (bin: string, c: On) => Reviser = claudeReviser): SwitchableReviser {
  let correction = initial;
  let inner: Reviser | null = null;
  const start = () => {
    inner?.close();
    inner = bin && correction.model !== "off" ? make(bin, correction as On) : null;
  };
  start();
  return {
    current: () => correction,
    on: () => inner !== null,
    set(next) {
      if (next.model === correction.model && next.effort === correction.effort) return;
      correction = next;
      start();
    },
    revise: (text, context) => (inner ? inner.revise(text, context) : Promise.resolve(null)),
    close: () => inner?.close(),
  };
}
