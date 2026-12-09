// A digest: what a finished or failed turn did, in at most four short lines, for a card on Now.
// The digest service (../../digest/) writes them, one model call per turn whose reply is too long
// to be its own; no working agent is asked for one. Pure, no network.
import { asciiLine, stripMarkdown } from "../hud/text.ts";
import { HOME_MACHINE, type MachineId, type RunId, type ThreadId, type ThreadShell } from "../t3/types.ts";
import { extractHud, HUD_MAX_LINES } from "../t3/old-hud.ts";

export const DIGEST_LINES = HUD_MAX_LINES;
export const DIGEST_CHARS = 40;

/**
 * Where the lines came from. `model`: a model call wrote them. `fits`: the reply already fits
 * DIGEST_LINES lines of DIGEST_CHARS. `block`: an old reply's `HUD:` block.
 */
export type DigestSource = "model" | "fits" | "block";

export interface Digest {
  threadId: ThreadId;
  /** The machine the thread runs on, as the app names it: a linked T3's environment id. Absent: the service's own T3. */
  machine?: MachineId;
  /** The run whose reply it digests. It stands only while that run is the thread's latest. */
  runId: RunId;
  lines: readonly string[];
  source: DigestSource;
}

const SOURCES: readonly DigestSource[] = ["model", "fits", "block"];

/** Lines a card can show: one to DIGEST_LINES of printable ASCII, none empty or over DIGEST_CHARS. */
const lawful = (lines: readonly string[]): boolean =>
  lines.length >= 1 && lines.length <= DIGEST_LINES && lines.every((l) => /^[\x20-\x7e]+$/.test(l) && l.trim() === l && l.length <= DIGEST_CHARS);

/** Markdown a model might slip in: a bullet, a heading, a quote, emphasis, code, a link or a label line. */
const MARKDOWN = /^\s*(?:[-*+>#]|\d+[.)])\s|\*\*|`|\[[^\]]*\]\(|^\s*(?:HUD|NEXT|CHOICES)\s*:/im;

/**
 * What is wrong with a model's reply as a digest, in words a retry can act on, or null when it
 * keeps the contract: one to four lines of plain ASCII, each at most DIGEST_CHARS, no blank line
 * inside, no markdown.
 */
export function digestProblem(raw: string): string | null {
  const lines = raw.replace(/\r\n?/g, "\n").trim().split("\n");
  if (!raw.trim()) return "it was empty";
  if (MARKDOWN.test(raw)) return "it used markdown or a label";
  if (lines.length > DIGEST_LINES) return `it had ${lines.length} lines, over ${DIGEST_LINES}`;
  if (lines.some((l) => !l.trim())) return "it had a blank line";
  const long = lines.filter((l) => l.trim().length > DIGEST_CHARS);
  if (long.length) return `${long.map((l) => `"${l.trim()}" is ${l.trim().length} characters`).join("; ")}, over ${DIGEST_CHARS}`;
  return lawful(lines.map((l) => l.trim())) ? null : "it was not plain ASCII";
}

/** A model's reply as a digest's lines, or null when it breaks the contract. Untrusted, so never repaired. */
export const acceptDigest = (raw: string): string[] | null => (digestProblem(raw) ? null : raw.replace(/\r\n?/g, "\n").trim().split("\n").map((l) => l.trim()));

/**
 * The digest a reply has without a model call: an old `HUD:` block's lines, or the reply itself
 * when it fits. Null when it needs a model.
 */
export function freeDigest(reply: string): { lines: string[]; source: DigestSource } | null {
  const { hud, body } = extractHud(reply);
  if (hud) return { lines: hud.slice(0, DIGEST_LINES), source: "block" };
  const lines = stripMarkdown(body).split("\n").map(asciiLine).filter(Boolean);
  return lawful(lines) ? { lines, source: "fits" } : null;
}

/** A digest as the service sends it, or null when it is not one. */
export function decodeDigest(v: unknown): Digest | null {
  if (typeof v !== "object" || v === null) return null;
  const { threadId, runId, lines, source, machine } = v as Record<string, unknown>;
  if (typeof threadId !== "string" || typeof runId !== "string" || !SOURCES.includes(source as DigestSource)) return null;
  if (!Array.isArray(lines) || !lines.every((l) => typeof l === "string") || !lawful(lines)) return null;
  if (machine !== undefined && (typeof machine !== "string" || !machine)) return null;
  return { threadId, ...(machine && machine !== HOME_MACHINE ? { machine } : {}), runId, lines, source: source as DigestSource };
}

/**
 * The lines a screen leads with in place of the reply's own, while the digest's run is the
 * thread's latest. Only a model's digest: a reply that fits is already its own first lines, and
 * the screens read an old block themselves.
 */
export const digestLines = (t: ThreadShell, d: Digest | null | undefined): readonly string[] | null =>
  d && d.source === "model" && d.runId === t.latestRunId && digestMachine(d) === (t.machine?.id ?? HOME_MACHINE) ? d.lines : null;

/** The machine a digest is of, as the app names machines. */
export const digestMachine = (d: Pick<Digest, "machine">): MachineId => d.machine ?? HOME_MACHINE;
