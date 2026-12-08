// The recorder's "Your words" round: short sentences a developer would say to an agent, each
// carrying one or two of the operator's words, built here from templates and never by a model.
// The words come from the lexicon by rank, the ones no recording has heard first, so three
// minutes of reading covers the words that matter most and the next round gets the next ones.
// The sentences hold the operator's real words: the ear serves them to the operator's own page
// and they never reach git or a log.
import { type Entry, type Shown } from "../src/voice/lexicon.ts";
import { FILE, isCode } from "../src/voice/vocabulary.ts";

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

/**
 * The next round: the words that hold a slot, by rank, the ones heard fewest times in the
 * operator's voice first. Two words a sentence, plain words between them.
 */
export function roundOf(shown: Shown, sentences = ROUND_SENTENCES): RoundSentence[] {
  const queue = shown.entries
    .map((e, rank) => ({ e, rank }))
    .sort((a, b) => (a.e.voice?.of ?? 0) - (b.e.voice?.of ?? 0) || a.rank - b.rank)
    .map((x) => x.e)
    .slice(0, sentences * 2);
  const used = new Map<Kind, number>();
  const clause = (e: Entry) => {
    const kind = kindOf(e);
    const n = used.get(kind) ?? 0;
    used.set(kind, n + 1);
    return CLAUSES[kind][n % CLAUSES[kind].length]!.replace("{}", () => e.term);
  };
  const out: RoundSentence[] = [];
  for (let i = 0; i < queue.length; i += 2) {
    const [a, b] = [queue[i]!, queue[i + 1]];
    const n = out.length;
    const text = b ? PAIRS[n % PAIRS.length]!(clause(a), clause(b)) : SINGLES[n % SINGLES.length]!(clause(a));
    out.push({ id: `words-${n + 1}`, text, terms: b ? [a.term, b.term] : [a.term] });
  }
  return out;
}
