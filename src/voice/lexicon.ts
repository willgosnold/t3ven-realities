// The lexicon: the operator's own words, kept on bob beside the ear, each with the spellings the
// recogniser writes for it. The miner (scripts/lexicon.ts) ranks them into one file; the
// operator's pins, removals and additions live in another and apply when the lexicon is read, so
// a rebuild never brings back a word the operator removed. What the recogniser made of each word
// in the operator's own recorded voice applies when the lexicon is read too, and outranks what
// synthetic voices suggested (ear/learn.ts). `forTake` merges the lexicon with a
// session's vocabulary into the `{term, aliases}` form both our ear and T3 Code's engine take.
// docs/EAR.md has the method and the numbers.

/** A word for a speech engine: its spelling, and the ways the recogniser writes it instead. */
export interface Word {
  readonly term: string;
  readonly aliases: readonly string[];
}

/**
 * Where a word came from. `t3`: the operator's custom words in T3 Code. `added`: added on the
 * Words page. `corrections`: the ear's correction pass changed a word into it in real use.
 * `messages`: the operator wrote it. `people`: someone in a repository the operator commits to.
 * `projects`: the name of a T3 project or its repository. `branches`, `dependencies` and
 * `machines` (hosts and services): a file names it, which says nothing about who says it.
 * Lexicons built before the last three existed filed all of them under `projects`.
 */
export type Source = "t3" | "added" | "corrections" | "messages" | "people" | "projects" | "branches" | "dependencies" | "machines";

export const SOURCES: readonly Source[] = ["t3", "added", "corrections", "messages", "people", "projects", "branches", "dependencies", "machines"];

/** What the recogniser, with no hints, made of a word in the operator's own recordings. */
export interface Voice {
  /** Mentions it wrote right, of all it could tell apart. */
  readonly right: number;
  readonly of: number;
  /** What it wrote instead, most often first. */
  readonly heard: readonly string[];
}

/** A word's voice evidence, and the spellings from it that are safe to snap. */
export interface Learned {
  readonly voice: Voice;
  readonly aliases: readonly string[];
}

export interface Entry extends Word {
  readonly sources: readonly Source[];
  /** Operator messages that use it. */
  readonly said: number;
  /** The day it was last said or touched, ISO, or null when unknown. */
  readonly lastSeen: string | null;
  /** What the recogniser made of it in synthetic speech, or null when it was not tried. */
  readonly heard: { readonly right: number; readonly of: number } | null;
  /** What it made of it in the operator's own voice, or null when no recording says. */
  readonly voice: Voice | null;
  /** Times the correction pass changed a word into it in real use. */
  readonly corrected: number;
  readonly pinned: boolean;
}

/** What the miner writes: entries that earned a slot, best first. */
export interface Lexicon {
  readonly builtAt: string | null;
  readonly entries: readonly Entry[];
  /**
   * No slot unless the operator's voice gets one wrong: words the synthetic voices all got right,
   * and words only a branch, a dependency or a machine names.
   */
  readonly fine: readonly Entry[];
}

/** The operator's own changes, by term, kept apart from what the miner writes. */
export interface Edits {
  readonly pinned: readonly string[];
  readonly removed: readonly string[];
  readonly added: readonly Word[];
}

export type Edit =
  | { readonly op: "pin" | "unpin" | "remove" | "restore"; readonly term: string }
  | { readonly op: "add"; readonly term: string; readonly aliases: readonly string[] };

/** What the Words page shows. */
export interface Shown {
  readonly builtAt: string | null;
  /** The words the ear listens for, best first. */
  readonly entries: readonly Entry[];
  /** Words the operator's voice gets right: they give up their slot. */
  readonly confirmed: readonly Entry[];
  readonly removed: readonly string[];
}

export interface Limits {
  readonly terms: number;
  /** Longest term or alias, in characters. */
  readonly length: number;
  readonly aliases: number;
}

/** Our ear: the protocol's hint cap (src/voice/protocol.ts). */
export const EAR_LIMITS: Limits = { terms: 200, length: 80, aliases: 8 };
/** T3 Code's custom words (`SpeechCustomWords` in packages/contracts/src/speech.ts). */
export const T3_LIMITS: Limits = { terms: 100, length: 50, aliases: 8 };

export const NO_EDITS: Edits = { pinned: [], removed: [], added: [] };
export const EMPTY: Lexicon = { builtAt: null, entries: [], fine: [] };

/** One key per spelling, as T3 Code compares them: trimmed, NFC, lowercase. */
export const keyOf = (s: string) => s.trim().normalize("NFC").toLowerCase();
/** Letters and digits only: "Tail-scale" and "tail scale" are one word to a recogniser. */
const sound = (s: string) => keyOf(s).replace(/[^\p{L}\p{N}]+/gu, "");

/** Kept whatever the limits: the operator's own words. */
export const kept = (e: Pick<Entry, "pinned" | "sources">) => e.pinned || e.sources.includes("t3") || e.sources.includes("added");

/**
 * What says the operator says a word. `uses`: they wrote it, added, pinned or corrected to it, it
 * is one of their T3 words, or their recorded voice got it wrong. `name`: it names one of their
 * projects or repositories, or someone they commit beside: they address those by name. `none`:
 * only a file names it. `uses` outranks `name`, and `none` earns no slot and no round sentence.
 */
export type Evidence = "uses" | "name" | "none";

export function evidenceOf(e: Pick<Entry, "pinned" | "sources" | "said" | "corrected" | "voice">): Evidence {
  if (kept(e) || e.said > 0 || e.corrected > 0 || (e.voice && e.voice.right < e.voice.of)) return "uses";
  if (e.sources.includes("projects") || e.sources.includes("people")) return "name";
  return "none";
}

/** Words that hold a slot on the synthetic voices' word alone: no recording, no correction, not the operator's own. */
export const guessed = (entries: readonly Entry[]) => entries.filter((e) => !e.voice && !e.corrected && !kept(e)).length;

const str = (v: unknown, max = 80): string | null => (typeof v === "string" && v.trim() && v.length <= max ? v.trim() : null);
const strs = (v: unknown, max = 80): string[] => (Array.isArray(v) ? v.map((x) => str(x, max)).filter((x): x is string => x !== null) : []);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);

function decodeEntry(v: unknown): Entry | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const term = str(o.term);
  if (!term) return null;
  const h = o.heard as Record<string, unknown> | null | undefined;
  const said = o.voice as Record<string, unknown> | null | undefined;
  return {
    term,
    aliases: strs(o.aliases).slice(0, EAR_LIMITS.aliases),
    sources: strs(o.sources).filter((s): s is Source => (SOURCES as string[]).includes(s)),
    said: num(o.said),
    lastSeen: str(o.lastSeen, 40),
    heard: h && typeof h === "object" ? { right: num(h.right), of: num(h.of) } : null,
    voice: said && typeof said === "object" && num(said.of) > 0 ? { right: num(said.right), of: num(said.of), heard: strs(said.heard).slice(0, EAR_LIMITS.aliases) } : null,
    corrected: num(o.corrected),
    pinned: o.pinned === true,
  };
}

/** The miner's file, or the ear's answer, decoded. Anything malformed is dropped, never thrown. */
const entriesOf = (v: unknown) => (Array.isArray(v) ? v.map(decodeEntry).filter((e): e is Entry => e !== null) : []);

export function decodeLexicon(v: unknown): Lexicon {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return { builtAt: str(o.builtAt, 40), entries: entriesOf(o.entries), fine: entriesOf(o.fine) };
}

export function decodeShown(v: unknown): Shown {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return { builtAt: str(o.builtAt, 40), entries: entriesOf(o.entries), confirmed: entriesOf(o.confirmed), removed: strs(o.removed) };
}

const decodeWord = (v: unknown): Word | null => {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const term = str(o.term, T3_LIMITS.length);
  return term ? { term, aliases: strs(o.aliases, T3_LIMITS.length).slice(0, T3_LIMITS.aliases) } : null;
};

export function decodeEdits(v: unknown): Edits {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return { pinned: strs(o.pinned), removed: strs(o.removed), added: Array.isArray(o.added) ? o.added.map(decodeWord).filter((w): w is Word => w !== null) : [] };
}

/** One change from the Words page, or null when it is not one. Terms and aliases follow T3's limits. */
export function decodeEdit(v: unknown): Edit | null {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const term = str(o.term, T3_LIMITS.length);
  if (!term) return null;
  if (o.op === "pin" || o.op === "unpin" || o.op === "remove" || o.op === "restore") return { op: o.op, term };
  if (o.op === "add") return { op: "add", term, aliases: strs(o.aliases, T3_LIMITS.length).filter((a) => keyOf(a) !== keyOf(term)).slice(0, T3_LIMITS.aliases) };
  return null;
}

const without = (list: readonly string[], term: string) => list.filter((t) => keyOf(t) !== keyOf(term));

export function applyEdit(edits: Edits, edit: Edit): Edits {
  const { term } = edit;
  switch (edit.op) {
    case "pin":
      return { ...edits, pinned: [...without(edits.pinned, term), term], removed: without(edits.removed, term) };
    case "unpin":
      return { ...edits, pinned: without(edits.pinned, term) };
    case "remove":
      return { pinned: without(edits.pinned, term), removed: [...without(edits.removed, term), term], added: edits.added.filter((w) => keyOf(w.term) !== keyOf(term)) };
    case "restore":
      return { ...edits, removed: without(edits.removed, term) };
    case "add":
      return { ...edits, removed: without(edits.removed, term), added: [...edits.added.filter((w) => keyOf(w.term) !== keyOf(term)), { term, aliases: edit.aliases }] };
  }
}

/**
 * The lexicon as the operator left it, and as their voice says: removals gone for good, additions
 * and pins first, then words the voice gets wrong, then the synthetic voices' guesses, the words
 * the operator uses before the names (`evidenceOf`); a word with no evidence gets no slot. A word the
 * voice gets right every time gives up its slot unless the operator keeps it or a real correction
 * says otherwise. A word the voice gets wrong takes a slot even if the synthetic voices got it
 * right, and what the voice wrote replaces what they wrote.
 */
export function effective(lexicon: Lexicon, edits: Edits, learned: ReadonlyMap<string, Learned> = new Map()): Shown {
  const removed = new Set(edits.removed.map(keyOf));
  const pinned = new Set(edits.pinned.map(keyOf));
  const added = new Map(edits.added.map((w) => [keyOf(w.term), w]));
  const mined = [...lexicon.entries, ...lexicon.fine.filter((e) => learned.has(keyOf(e.term)) || added.has(keyOf(e.term)) || pinned.has(keyOf(e.term)))];
  const fromMiner: Entry[] = [];
  for (const e of mined) {
    const k = keyOf(e.term);
    if (removed.has(k)) continue;
    const a = added.get(k);
    added.delete(k);
    fromMiner.push({
      ...e,
      aliases: a ? [...new Set([...a.aliases, ...e.aliases])] : e.aliases,
      sources: a && !e.sources.includes("added") ? ["added", ...e.sources] : e.sources,
      pinned: e.pinned || pinned.has(k),
    });
  }
  const fresh: Entry[] = [...added.values()]
    .filter((w) => !removed.has(keyOf(w.term)))
    .map((w) => ({ term: w.term, aliases: w.aliases, sources: ["added"], said: 0, lastSeen: null, heard: null, voice: null, corrected: 0, pinned: pinned.has(keyOf(w.term)) }));
  const own: Entry[] = [], wrong: Entry[] = [], rest: Entry[] = [], confirmed: Entry[] = [];
  for (const e of [...fresh, ...fromMiner]) {
    const l = learned.get(keyOf(e.term));
    const real = !!l && l.voice.right < l.voice.of;
    const entry = l ? { ...e, voice: l.voice, aliases: real ? [...new Set([...l.aliases, ...(kept(e) || e.corrected ? e.aliases : [])])] : e.aliases } : e;
    if (kept(entry)) own.push(entry);
    else if (real || entry.corrected) wrong.push(entry);
    else if (l) confirmed.push(entry);
    else if (evidenceOf(entry) !== "none") rest.push(entry);
  }
  // Every word the operator uses outranks every name, whatever order the file has them in.
  const names = rest.filter((e) => evidenceOf(e) === "name");
  return { builtAt: lexicon.builtAt, entries: [...own, ...wrong, ...rest.filter((e) => evidenceOf(e) === "uses"), ...names], confirmed, removed: edits.removed };
}

/**
 * The words for one take, within an engine's limits: the operator's own words first, then the
 * session's (what is in play now outranks the lexicon), then the lexicon's. The session takes at
 * most half of what is left while the lexicon has words, so a busy session never crowds out the
 * words the operator says. Every spelling is unique across terms and aliases, as T3 requires.
 */
export function forTake(session: readonly string[], entries: readonly Entry[], limits: Limits): Word[] {
  const byKey = new Map(entries.map((e) => [sound(e.term), e]));
  const own = entries.filter(kept);
  const rest = entries.filter((e) => !kept(e));
  const room = Math.max(0, limits.terms - own.length);
  const sessionRoom = room - Math.min(rest.length, Math.floor(room / 2));
  const spelled = new Set<string>();
  const out: Word[] = [];
  const add = (term: string, aliases: readonly string[]) => {
    if (out.length >= limits.terms || term.length > limits.length || !sound(term) || spelled.has(keyOf(term))) return false;
    spelled.add(keyOf(term));
    const taken: string[] = [];
    for (const a of aliases) {
      if (taken.length >= limits.aliases || a.length > limits.length || spelled.has(keyOf(a)) || !sound(a)) continue;
      spelled.add(keyOf(a));
      taken.push(a);
    }
    out.push({ term, aliases: taken });
    return true;
  };
  for (const e of own) add(e.term, e.aliases);
  let fromSession = 0;
  for (const s of session) {
    if (fromSession >= sessionRoom) break;
    if (add(s, byKey.get(sound(s))?.aliases ?? [])) fromSession++;
  }
  for (const e of rest) add(e.term, e.aliases);
  return out;
}
