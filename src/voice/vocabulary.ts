// The words the ear should spell right in one session: the names the operator sees, plus the
// branches, files and identifiers their threads are working on and the names they use themselves.
// Only code-shaped tokens and proper nouns are taken, never a plain word, because every hint is a
// spelling the ear may snap a near-miss to.
import { forTake, type Entry, type Limits, type Word } from "./lexicon.ts";
import { MAX_HINT_LENGTH, MAX_HINTS } from "./protocol.ts";

export interface VocabularySource {
  /** Said as written: T-3PO, project names, thread titles. */
  names: readonly string[];
  /** The threads' git branches. */
  branches: readonly string[];
  /**
   * Recent text from the threads, newest last: commands, file paths, ticker lines such as
   * `Edit model.ts`, and the operator's own messages (`You: ...`).
   */
  activity: readonly string[];
}

/** camelCase, PascalCase with an inner capital, snake_case, kebab-case, or letters with digits. */
const CODE = [/^[a-z][a-z0-9]*[A-Z][A-Za-z0-9]*$/, /^[A-Z][a-z0-9]+[A-Z][A-Za-z0-9]*$/, /^[A-Za-z0-9]+(?:_[A-Za-z0-9]+)+$/, /^[a-z0-9]+(?:-[a-z0-9]+)+$/, /^[A-Za-z]+[0-9][A-Za-z0-9]*$/];
/** A code-shaped token: an identifier, a kebab name, letters with digits. */
export const isCode = (t: string) => t.length >= 3 && /[A-Za-z]/.test(t) && !/^[0-9a-f]{7,}$/.test(t) && CODE.some((re) => re.test(t));
/** A file name: a stem, a dot and a short extension. */
export const FILE = /^[A-Za-z0-9_.-]*[A-Za-z0-9]\.[A-Za-z0-9]{1,5}$/;
/** A capitalized word inside a sentence (Jarvis, Moonshine), not its first word. */
const PROPER = /^[A-Z][a-z]{2,}$/;

function tokensOf(line: string): string[] {
  const out: string[] = [];
  const parts = line.replace(/^You:\s*/, "").split(/\s+/);
  for (const [i, raw] of parts.entries()) {
    const t = raw.replace(/^[^A-Za-z0-9_./-]+|[^A-Za-z0-9_]+$/g, "");
    if (!t || t.startsWith("-") || /:\/\//.test(raw)) continue;
    const base = t.split("/").filter(Boolean).at(-1) ?? "";
    if (FILE.test(base) && /[a-z]/i.test(base)) out.push(base);
    else if (!t.includes("/") && isCode(t)) out.push(t);
    else if (i > 0 && !/[.!?:]$/.test(parts[i - 1]!) && PROPER.test(t)) out.push(t);
  }
  return out;
}

/** The session's hints, most useful first, at most MAX_HINTS of them. */
export function vocabulary({ names, branches, activity }: VocabularySource): string[] {
  const seen = new Map<string, { count: number; last: number }>();
  activity.forEach((line, at) => {
    for (const t of tokensOf(line)) {
      const s = seen.get(t);
      seen.set(t, { count: (s?.count ?? 0) + 1, last: at });
    }
  });
  const fromActivity = [...seen.entries()].sort(([, a], [, b]) => b.count - a.count || b.last - a.last).map(([t]) => t);
  const codeBranches = branches.filter((b) => /[^a-z]/.test(b));
  const all = [...names, ...codeBranches, ...fromActivity].map((n) => n.trim()).filter((n) => n && n.length <= MAX_HINT_LENGTH);
  const unique = new Map<string, string>();
  for (const n of all) if (!unique.has(n.toLowerCase())) unique.set(n.toLowerCase(), n);
  return [...unique.values()].slice(0, MAX_HINTS);
}

/** The session's words merged with the lexicon's, as `{term, aliases}` within an engine's limits. */
export const customWords = (source: VocabularySource, lexicon: readonly Entry[], limits: Limits): Word[] => forTake(vocabulary(source), lexicon, limits);
