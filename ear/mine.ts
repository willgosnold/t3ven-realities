// The lexicon miner's pure core. A World is everything the operator has said or worked on; the
// miner finds the words in it a general recogniser would not know, the probe (ear/probe.ts) says
// how each comes out of the recogniser, and `build` keeps the ones that come out wrong, ranked
// by how often and how lately the operator uses them and how badly they are heard. scripts/lexicon.ts
// gathers the operator's world and runs this; docs/EAR.md has the method and the numbers.
import { evidenceOf, keyOf, kept, type Entry, type Evidence, type Lexicon, type Source, type Word } from "../src/voice/lexicon.ts";
import { FILE, isCode } from "../src/voice/vocabulary.ts";
import type { English } from "./english.ts";
import { squash } from "./hints.ts";

/** A word ranked above this in spoken English is plain English: the recogniser knows it. */
export const COMMON = 20_000;
/** The most entries a lexicon keeps. */
export const MAX_ENTRIES = 300;

export interface Dated {
  readonly text: string;
  /** ISO time, or null when unknown. */
  readonly at: string | null;
}

/** Everything the miner reads, already gathered. */
export interface World {
  /** The operator's own messages. */
  readonly messages: readonly Dated[];
  /** People's names: commit and pull request authors in repositories the operator commits to. */
  readonly people: readonly Dated[];
  /** The names of T3 projects and their repositories. */
  readonly projects: readonly Dated[];
  /** Words of branch names. */
  readonly branches: readonly Dated[];
  /** Dependency names from manifests. */
  readonly dependencies: readonly Dated[];
  /** Host and service names. */
  readonly machines: readonly Dated[];
  /** The operator's own custom words in T3 Code. Always kept. */
  readonly t3: readonly Word[];
  /** What the ear's correction pass changed in real use: `heard` became `wrote`. */
  readonly corrections: readonly { readonly heard: string; readonly wrote: string; readonly at: string | null }[];
}

export interface Candidate {
  readonly term: string;
  /** How a synthetic voice is told to say it. */
  readonly say: string;
  readonly sources: readonly Source[];
  readonly said: number;
  readonly lastSeen: string | null;
  readonly corrected: number;
  /** What the correction pass saw instead, in real use. */
  readonly misheard: readonly string[];
  /** The operator's own spellings, from T3. */
  readonly aliases: readonly string[];
}

/** What the recogniser wrote for a word in each carrier sentence; null where the carrier came back garbled. */
export type Heard = readonly (string | null)[];

const ACRONYM = /^[A-Z]{2,5}s?$/;
const WORD = /^[A-Za-z][A-Za-z'-]*[A-Za-z]$/;

/** The tokens of a message, with surrounding punctuation gone. Links, paths and hashes are not words. */
export function tokensOf(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.replace(/```[\s\S]*?```/g, " ").split(/\s+/)) {
    if (/:\/\/|@|\\/.test(raw)) continue;
    const t = raw.replace(/^[^A-Za-z0-9_]+|[^A-Za-z0-9_]+$/g, "").replace(/'s$/, "");
    if (t) out.push(t);
  }
  return out;
}

/**
 * Whether a general recogniser might not know `token`: a code-shaped token, an acronym, or a word
 * outside the COMMON most frequent words of spoken English. Paths, numbers and hashes are not.
 */
export function isCandidate(token: string, english: English, common = COMMON): boolean {
  if (token.length < 3 || token.length > 40 || !/[a-z]/i.test(token) || token.includes("/")) return false;
  if (/^[0-9a-f]{7,}$/i.test(token) || /^v?\d/.test(token)) return false;
  if (FILE.test(token) || isCode(token) || ACRONYM.test(token)) return true;
  if (!WORD.test(token)) return false;
  return !forms(token.toLowerCase()).some((f) => (english.get(f) ?? Infinity) <= common);
}

/** A word and the stems it may be inflected from: "tackled" is "tackle", "don't" is "don". */
function forms(w: string): string[] {
  const base = w.split("'")[0]!;
  const out = [w, base];
  for (const [end, put] of [["ies", "y"], ["es", ""], ["s", ""], ["ed", ""], ["ed", "e"], ["ing", ""], ["ing", "e"], ["ly", ""], ["ally", ""], ["er", ""], ["ers", ""]] as const)
    if (base.endsWith(end) && base.length - end.length >= 3) out.push(base.slice(0, -end.length) + put);
  return out;
}

/** How a synthetic voice is told to say a term: `earClient.ts` as "ear client dot ts", `OIDC` as "O I D C". */
export function sayOf(term: string): string {
  if (ACRONYM.test(term)) return term.replace(/s$/, "").split("").join(" ");
  return term
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/\./g, " dot ")
    .replace(/[_/-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const words = (s: string) => s.trim().split(/\s+/);
const later = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);

/** The phrase spans of a message, by lowercase key, so a name of two words is found as one. */
function mentions(messages: readonly Dated[]) {
  const index = messages.map((m) => {
    const toks = tokensOf(m.text).map((t) => t.toLowerCase());
    return { at: m.at, toks, set: new Set(toks) };
  });
  return (term: string): { said: number; lastSeen: string | null } => {
    const ws = words(term.toLowerCase());
    let said = 0;
    let lastSeen: string | null = null;
    for (const m of index) {
      if (!m.set.has(ws[0]!)) continue;
      const hit = ws.length === 1 || m.toks.some((_, i) => ws.every((w, k) => m.toks[i + k] === w));
      if (hit) (said++, (lastSeen = later(lastSeen, m.at)));
    }
    return { said, lastSeen };
  };
}

/**
 * Every word in the world worth asking the recogniser about. Messages give a word only when it
 * comes up in two or more of them, so one-off typos and pasted text stay out.
 */
export function candidates(world: World, english: English): Candidate[] {
  type Acc = { spellings: Map<string, number>; sources: Set<Source>; seen: string | null; corrected: number; misheard: string[]; aliases: string[] };
  const all = new Map<string, Acc>();
  const note = (term: string, source: Source, at: string | null, more: Partial<Pick<Acc, "corrected" | "misheard" | "aliases">> = {}) => {
    const k = keyOf(term);
    if (!k || term.length > 50) return;
    const a: Acc = all.get(k) ?? { spellings: new Map(), sources: new Set(), seen: null, corrected: 0, misheard: [], aliases: [] };
    a.spellings.set(term, (a.spellings.get(term) ?? 0) + 1);
    a.sources.add(source);
    a.seen = later(a.seen, at);
    a.corrected += more.corrected ?? 0;
    a.misheard.push(...(more.misheard ?? []));
    a.aliases.push(...(more.aliases ?? []));
    all.set(k, a);
  };
  const usage = new Map<string, number>();
  for (const m of world.messages) for (const t of new Set(tokensOf(m.text))) if (isCandidate(t, english)) usage.set(keyOf(t), (usage.get(keyOf(t)) ?? 0) + 1);
  for (const m of world.messages) for (const t of tokensOf(m.text)) if ((usage.get(keyOf(t)) ?? 0) >= 2 && isCandidate(t, english)) note(t, "messages", m.at);
  for (const p of world.people) {
    const name = p.text.trim().replace(/\s+/g, " ");
    if (/\bbot\b|\[bot\]|^github|dependabot|renovate|actions/i.test(name) || !/^[\p{L}' .-]+$/u.test(name)) continue;
    const parts = words(name);
    if (parts.length >= 2 && parts.length <= 4) note(name, "people", p.at);
    if (parts[0]!.length >= 3 && /^\p{Lu}/u.test(parts[0]!)) note(parts[0]!, "people", p.at);
  }
  for (const source of FACTS)
    for (const p of world[source]) {
      const name = p.text.trim();
      if (isCandidate(name, english) || (words(name).length <= 4 && words(name).some((w) => isCandidate(w, english)))) note(name, source, p.at);
    }
  for (const w of world.t3) note(w.term, "t3", null, { aliases: [...w.aliases] });
  for (const c of world.corrections) if (words(c.wrote).some((w) => isCandidate(w, english))) note(c.wrote, "corrections", c.at, { corrected: 1, misheard: [c.heard] });

  const said = mentions(world.messages);
  return [...all.values()].map((a) => {
    const term = [...a.spellings].sort((x, y) => y[1] - x[1])[0]![0];
    const usage = said(term);
    return {
      term,
      say: sayOf(term),
      sources: [...a.sources],
      said: usage.said,
      lastSeen: later(usage.lastSeen, a.seen),
      corrected: a.corrected,
      misheard: [...new Set(a.misheard)],
      aliases: [...new Set(a.aliases)],
    };
  });
}

/** Names a file holds, by the source they earn. */
const FACTS = ["projects", "branches", "dependencies", "machines"] as const;

/** What says the operator says a candidate, before any recording has. */
export const evidence = (c: Candidate): Evidence => evidenceOf({ ...c, pinned: false, voice: null });

/**
 * Which candidates to ask the recogniser about first: the most said, then the most sourced. A word
 * with no evidence is never asked about: it earns no slot, and if the operator's voice ever gets it
 * wrong, what the voice wrote replaces what the probe would have.
 */
export const probeOrder = (cs: readonly Candidate[]) =>
  [...cs].filter((c) => !c.sources.includes("t3") && evidence(c) !== "none").sort((a, b) => b.said - a.said || b.sources.length - a.sources.length || (b.lastSeen ?? "").localeCompare(a.lastSeen ?? ""));

/**
 * What the recogniser wrote for the word between a carrier's known words, or null when the
 * carrier itself came back different and the word cannot be told apart.
 */
export function heardAs(before: string, after: string, hyp: string): string | null {
  const toks = hyp.split(/\s+/).map((t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")).filter(Boolean);
  const head = squash(before), tail = squash(after);
  let i = 0;
  for (let acc = ""; i < toks.length && acc.length < head.length; i++) acc += squash(toks[i]!);
  if (squash(toks.slice(0, i).join(" ")) !== head) return null;
  let j = toks.length;
  for (let acc = ""; j > i && acc.length < tail.length; j--) acc = squash(toks[j - 1]!) + acc;
  if (squash(toks.slice(j).join(" ")) !== tail || j <= i) return null;
  return toks.slice(i, j).join(" ");
}

/**
 * Whether the recogniser wrote the term itself: the same words, whatever the case, hyphens and
 * punctuation. "tail scale" is not "Tailscale": without a hint the screen would show it apart.
 */
export function heardRight(span: string, term: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[-_]+/g, " ").replace(/[^\p{L}\p{N}. ]+/gu, "").replace(/\s+/g, " ").replace(/^\.+|\.+$/g, "").trim();
  return norm(span) === norm(term);
}

/** The most common words: a phrase that starts or ends on one ("to bounce") is everyday speech. */
const GLUE = 100;

/**
 * Whether a spelling the recogniser wrote can be an alias, given how many times it came back.
 * Each one is a phrase the hints will snap exactly, so everyday speech must not hold it. One plain
 * English word cannot: "when" for Qwen would turn every "when" into Qwen. A phrase with a word
 * no one says every day can ("your client.ts", "CEO Omara"). A phrase of only everyday words
 * cannot start or end on a little one ("to bounce" for debounce, "tail it" for tailnet) and must
 * have come back twice ("tail scale"). Nor can the term itself.
 */
export function goodAlias(alias: string, term: string, english: English, seen = 1): boolean {
  if (squash(alias).length < 3 || alias.length > 50 || heardRight(alias, term)) return false;
  const ws = words(alias);
  if (ws.length === 1) return isCandidate(alias, english);
  if (ws.some((w) => isCandidate(w.replace(/[^\p{L}\p{N}._-]+/gu, ""), english))) return true;
  if ([ws[0]!, ws.at(-1)!].some((w) => (english.get(w.toLowerCase()) ?? Infinity) <= GLUE)) return false;
  return seen >= 2;
}

const DAY = 86_400_000;

/**
 * How much a word deserves a slot. Real corrections come first, since synthetic voices only
 * stand in for the operator's; then how badly it is heard, times how often and how lately it is said.
 */
export function score(e: Pick<Entry, "said" | "lastSeen" | "heard" | "corrected">, now: Date): number {
  const miss = e.heard && e.heard.of ? 1 - e.heard.right / e.heard.of : 0;
  const age = e.lastSeen ? Math.max(0, (now.getTime() - Date.parse(e.lastSeen)) / DAY) : 365;
  return (e.corrected ? 100 + e.corrected : 0) + miss * Math.log2(2 + e.said) * 0.5 ** (age / 180);
}

/**
 * The lexicon: every candidate with evidence that is misheard, corrected or the operator's own,
 * the words the operator uses before the names, best first; and the rest, which take no slot
 * until the operator's voice gets one wrong: the ones the synthetic voices all got right, and the
 * ones only a branch, a dependency or a machine names.
 */
export function build(cs: readonly Candidate[], heard: ReadonlyMap<string, Heard>, english: English, now: Date): Lexicon {
  const entries: Entry[] = [];
  const fine: Entry[] = [];
  for (const c of cs) {
    const spans = heard.get(c.say) ?? null;
    const right = spans?.filter((s) => s !== null && heardRight(s, c.term)).length ?? 0;
    const h = spans && { right, of: spans.length };
    // A real correction weighs as two synthetic sightings: it is the operator's own voice.
    const misheard = [...c.misheard, ...c.misheard, ...(spans ?? []).filter((s): s is string => s !== null && !heardRight(s, c.term))];
    const counts = new Map<string, { alias: string; n: number }>();
    for (const m of misheard) {
      const k = keyOf(m);
      counts.set(k, { alias: counts.get(k)?.alias ?? m, n: (counts.get(k)?.n ?? 0) + 1 });
    }
    const good = [...counts.values()].filter((x) => goodAlias(x.alias, c.term, english, x.n));
    const aliases = [...new Set([...c.aliases, ...good.sort((a, b) => b.n - a.n).map((x) => x.alias)])].slice(0, 8);
    const entry: Entry = { term: c.term, aliases, sources: c.sources, said: c.said, lastSeen: c.lastSeen, heard: h, voice: null, corrected: c.corrected, pinned: false };
    const has = evidence(c);
    if (has !== "none" && (kept(entry) || c.corrected || (h && h.right < h.of))) entries.push(entry);
    else if (h || has === "none") fine.push(entry);
  }
  const tier = (e: Entry) => (kept(e) ? 0 : evidenceOf(e) === "uses" ? 1 : 2);
  entries.sort((a, b) => tier(a) - tier(b) || score(b, now) - score(a, now) || a.term.localeCompare(b.term));
  fine.sort((a, b) => b.said - a.said || a.term.localeCompare(b.term));
  return { builtAt: now.toISOString(), entries: entries.slice(0, MAX_ENTRIES), fine: fine.slice(0, MAX_ENTRIES) };
}

/** The recorder takes at most this many characters a sentence (ear/serve.ts). */
const SENTENCE_CHARS = 300;
const SENTENCE_WORDS = { min: 6, max: 30 } as const;

/** Whether a sentence reads aloud as written: no code, link, path or hash, and not too short or long. */
function readable(s: string): boolean {
  const n = s.split(/\s+/).length;
  return !/`|:\/\/|\bwww\.|@|[\\/]|\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,}\b/i.test(s) && n >= SENTENCE_WORDS.min && n <= SENTENCE_WORDS.max && s.length < SENTENCE_CHARS;
}

/** A message's sentences, one per line or per full stop, outside code blocks and without list marks. */
function sentencesIn(text: string): string[] {
  return text
    .replace(/```[\s\S]*?(```|$)/g, "\n")
    .split(/\n+/)
    .flatMap((line) => line.replace(/^\s*(?:[-*>]|\d+[.)])\s+/, "").split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/))
    .map((s) => s.trim().replace(/\s+/g, " "))
    .filter(Boolean);
}

/** Whether a sentence says a term: its words, in order, as whole tokens. */
export function carries(sentence: string, term: string): boolean {
  const toks = tokensOf(sentence).map((t) => t.toLowerCase());
  const ws = tokensOf(term).map((t) => t.toLowerCase());
  return ws.length > 0 && toks.some((_, i) => ws.every((w, k) => toks[i + k] === w));
}

/**
 * For each term the operator wrote, one sentence of theirs that says it and reads aloud as
 * written: 6 to 30 words, under the recorder's 300 characters, with no code, path, link or hash.
 * The newest message wins. A term with none gets no entry, and the round falls back to a template.
 */
export function ownSentences(messages: readonly Dated[], terms: readonly string[]): Map<string, string> {
  const newest = [...messages].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  const usable = newest.flatMap((m) => sentencesIn(m.text).filter(readable));
  const out = new Map<string, string>();
  for (const term of terms) {
    const s = usable.find((u) => carries(u, term));
    if (s) out.set(keyOf(term), s);
  }
  return out;
}
