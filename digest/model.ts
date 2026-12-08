// The one model call a digest costs: a single turn through the Claude Code CLI, with no tools, no
// MCP, no settings and no session kept, from an empty private folder. And a stub for journeys.
import { mkdirSync } from "node:fs";
import { acceptDigest, DIGEST_CHARS, digestProblem } from "../src/digest/digest.ts";
import type { DigestEffort, DigestModel } from "../src/digest/client.ts";
import { CLAUDE_MODEL_IDS } from "../ear/revise.ts";
import { DIGEST_SYSTEM, digestPrompt, type TurnInput } from "./prompt.ts";

/** A model's raw reply to one turn. Rejects when the call failed; the caller validates the text. */
export type Summarize = (turn: TurnInput, model: Exclude<DigestModel, "off">, effort: DigestEffort) => Promise<string>;

const CALL_MS = 60_000;

/**
 * A digest's lines from at most two calls: the second only when the first broke the contract,
 * told what was wrong, since models do not count characters well. Never repaired: a second miss
 * is no digest. Rejects when a call fails.
 */
export async function writeDigest(summarize: Summarize, turn: TurnInput, model: Exclude<DigestModel, "off">, effort: DigestEffort): Promise<{ lines: string[] | null; calls: number }> {
  const first = await summarize(turn, model, effort);
  const problem = digestProblem(first);
  if (!problem) return { lines: acceptDigest(first), calls: 1 };
  return { lines: acceptDigest(await summarize({ ...turn, retry: { previous: first, problem } }, model, effort)), calls: 2 };
}

/**
 * Calls `claude -p` once per turn. `cwd` is an empty folder the CLI may treat as its project; with
 * `--no-session-persistence` it keeps no transcript there or under ~/.claude (docs/DIGEST.md).
 */
export function claudeSummarize(bin: string, cwd: string): Summarize {
  mkdirSync(cwd, { recursive: true, mode: 0o700 });
  return async (turn, model, effort) => {
    const p = Bun.spawn(
      [bin, "-p", "--model", CLAUDE_MODEL_IDS[model], "--effort", effort, "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--disable-slash-commands", "--setting-sources", "", "--system-prompt", DIGEST_SYSTEM, "--output-format", "json"],
      { stdin: new Blob([digestPrompt(turn)]), stdout: "pipe", stderr: "pipe", cwd },
    );
    const timer = setTimeout(() => p.kill(), CALL_MS);
    try {
      const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
      let j: { result?: string; is_error?: boolean } | null = null;
      try {
        j = JSON.parse(out);
      } catch {}
      if (code !== 0 || !j || j.is_error || typeof j.result !== "string") throw new Error(`claude exited ${code}: ${(err || out).trim().slice(0, 200)}`);
      return j.result;
    } finally {
      clearTimeout(timer);
    }
  };
}

/**
 * A deterministic stand-in for journeys and tests: each of the reply's first sentences up to its
 * first comma or colon, cut at a word to fit. It needs no login and costs nothing.
 */
export const stubSummarize: Summarize = async ({ reply }) => {
  // DIGEST_STUB_MS stands in for a model's delay, so a journey sees first lines before the digest.
  await Bun.sleep(Number(process.env.DIGEST_STUB_MS ?? 0));
  const sentences = reply.replace(/\s+/g, " ").split(/(?<=[.!?])\s+/).filter(Boolean);
  const lines = sentences.slice(0, 3).map((s) => {
    let head = s.split(/[,:;]/)[0]!.replace(/[.!?]+$/, "").replace(/[^\x20-\x7e]/g, "").trim();
    while (head.length > DIGEST_CHARS) head = head.slice(0, head.lastIndexOf(" ") > 0 ? head.lastIndexOf(" ") : DIGEST_CHARS);
    return head;
  });
  return lines.filter(Boolean).join("\n");
};
