// The recorder's "Your words" round: the words the operator wrote, added or pinned, then the
// names of their projects and the people in them, that their voice has not yet got right, the
// ones no recording has heard first. A word whose only evidence is a correction or the voice
// keeps its slot but is not read again: reading time goes to the words the operator writes.
// A word the operator wrote is read in one of their own sentences (`ownSentences` in
// ear/mine.ts); any other gets a template sentence a developer would say to an agent, never one
// a model wrote. A round is as long as the words left, up to three minutes of reading, and empty
// when none is left. The sentences hold the operator's real words: the ear serves them to the
// operator's own page and they never reach git or a log.
import { evidenceOf, keyOf, kept, type Entry, type Shown } from "../src/voice/lexicon.ts";
import { FILE, isCode } from "../src/voice/vocabulary.ts";
import { carries } from "./mine.ts";

/** About three minutes of reading: 30 sentences of about 13 words, as long as the starter round's 40 of 9.5. */
export const ROUND_SENTENCES = 30;

export type Kind = "person" | "file" | "identifier" | "tool";

export interface RoundSentence {
  readonly id: string;
  readonly text: string;
  /** The operator's words it carries. */
  readonly terms: readonly string[];
}

export function kindOf(e: Entry): Kind {
  if (FILE.test(e.term)) return "file";
  if (isCode(e.term) && /[a-z][A-Z]|_/.test(e.term)) return "identifier";
  if (e.sources.includes("people") && /^\p{Lu}/u.test(e.term)) return "person";
  return "tool";
}

/** Clauses that each start on a verb, so a sentence never begins on the word itself. */
const CLAUSES: Record<Kind, readonly string[]> = {
  person: ["ask {} to review it", "tell {} the deploy is done", "send the notes to {}", "check with {} first", "wait for {} to reply"],
  file: ["open {} and read the top", "add a test to {}", "check the imports in {}", "move the helper out of {}", "look at the diff in {}"],
  identifier: ["rename {} everywhere", "find where {} is set", "log the value of {}", "add a comment above {}", "check who calls {}"],
  tool: ["look at {} again", "update {} to the latest", "check the logs from {}", "run the tests for {}", "ask about {} in the thread"],
};

/** Two clauses joined the ways people join them. The second clause starts lower case. */
const PAIRS: readonly ((a: string, b: string) => string)[] = [
  (a, b) => `${cap(a)}, then ${b}.`,
  (a, b) => `Can you ${a} and ${b}?`,
  (a, b) => `First ${a}, and after that ${b}.`,
  (a, b) => `Please ${a} before you ${b}.`,
];
const SINGLES: readonly ((a: string) => string)[] = [(a) => `Can you ${a}?`, (a) => `${cap(a)} for me.`];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The words a round asks for, in order: the operator's own before names, then the fewest recordings, then rank. */
export function roundWords(shown: Shown): Entry[] {
  const own = (e: Entry) => e.said > 0 || kept(e);
  const tier = (e: Entry) => (own(e) ? 0 : 1);
  return shown.entries
    .map((e, rank) => ({ e, rank }))
    .filter(({ e }) => (own(e) || evidenceOf(e) === "name") && !e.voice?.right)
    .sort((a, b) => tier(a.e) - tier(b.e) || (a.e.voice?.of ?? 0) - (b.e.voice?.of ?? 0) || a.rank - b.rank)
    .map((x) => x.e);
}

/**
 * The next round: each word in its own sentence when the operator wrote one that says it, which
 * also covers the round's other words it says; the rest two to a template sentence.
 */
export function roundOf(shown: Shown, own: ReadonlyMap<string, string> = new Map(), sentences = ROUND_SENTENCES): RoundSentence[] {
  const queue = roundWords(shown);
  const used = new Map<Kind, number>();
  const clause = (e: Entry) => {
    const kind = kindOf(e);
    const n = used.get(kind) ?? 0;
    used.set(kind, n + 1);
    return CLAUSES[kind][n % CLAUSES[kind].length]!.replace("{}", () => e.term);
  };
  const out: RoundSentence[] = [];
  const push = (text: string, terms: readonly string[]) => out.push({ id: `words-${out.length + 1}`, text, terms });
  const covered = new Set<string>();
  const waiting: Entry[] = [];
  const templated = (a: Entry, b?: Entry) => (b ? PAIRS[out.length % PAIRS.length]!(clause(a), clause(b)) : SINGLES[out.length % SINGLES.length]!(clause(a)));
  for (const e of queue) {
    if (out.length >= sentences) break;
    if (covered.has(keyOf(e.term))) continue;
    const mine = own.get(keyOf(e.term));
    if (mine && carries(mine, e.term)) {
      const terms = queue.filter((q) => !covered.has(keyOf(q.term)) && carries(mine, q.term)).map((q) => q.term);
      for (const t of terms) covered.add(keyOf(t));
      for (let i = waiting.length - 1; i >= 0; i--) if (covered.has(keyOf(waiting[i]!.term))) waiting.splice(i, 1);
      push(mine, terms);
    } else if (waiting.push(e) === 2) {
      const [a, b] = waiting.splice(0);
      push(templated(a!, b), [a!.term, b!.term]);
    }
  }
  if (waiting.length && out.length < sentences) push(templated(waiting[0]!), [waiting[0]!.term]);
  return out;
}
