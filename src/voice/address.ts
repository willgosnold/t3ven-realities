// An address is the first words of what was said. "Hey T-3PO, start a thread" goes to T-3PO as
// "start a thread"; words with no address go where they were already going. Every microphone and
// text field the app owns or hooks asks here: the voice page, pocket's words field, and the
// gateway's /v1/say door. The phrases are the operator's, kept with the gateway (docs/WAKE.md).

/** What the operator said, routed. A T-3PO `text` of "" is a bare address: a name and nothing else. */
export type Addressed = { readonly to: "t3po"; readonly text: string } | { readonly to: "none"; readonly text: string };

export const WAKE_DEFAULTS: readonly string[] = ["Hey T-3PO", "T-3PO"];

/** Words that may come before a name and are no part of it: filler and greetings. */
const LEAD = new Set(["um", "umm", "uh", "uhm", "er", "erm", "ah", "hmm", "mm", "okay", "ok", "so", "well", "oh", "alright", "hey", "hay", "a", "hi", "hello", "yo"]);
/** How many leading words of filler an address may come after. */
const MAX_LEAD = 4;

const NUMBERS: Record<string, string> = { zero: "0", oh: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9" };
/** Letters as a recogniser may spell them out: "tee three pee oh". */
const LETTERS: Record<string, string> = { tee: "t", tea: "t", pee: "p", pea: "p", oh: "o", bee: "b", cee: "c", dee: "d", gee: "g", jay: "j", kay: "k", vee: "v", zed: "z", zee: "z", ess: "s", em: "m", en: "n", el: "l", ar: "r", ex: "x" };

/** One word's possible spellings, lowercase, with 0 read as o so "T3P0" is "T3PO". */
function keys(word: string): string[] {
  const w = word.toLowerCase();
  const out = new Set([w, NUMBERS[w] ?? w, LETTERS[w] ?? w]);
  return [...out].map((k) => k.replace(/0/g, "o"));
}

const wordsOf = (s: string) => [...s.matchAll(/[A-Za-z0-9]+/g)].map((m) => ({ text: m[0], start: m.index, end: m.index + m[0].length }));

/** The name a phrase calls: its words after any greeting, squashed. "Hey T-3PO" is "t3po". */
function nameKey(phrase: string): string {
  const words = wordsOf(phrase).map((w) => w.text.toLowerCase());
  let i = 0;
  while (i < words.length && LEAD.has(words[i]!)) i++;
  return words
    .slice(i)
    .map((w) => keys(w).find((k) => /\d/.test(k)) ?? w.replace(/0/g, "o"))
    .join("");
}

/** Every way words [from, to) of `said` can be spelled, as far as they could still lead to a key `room` letters long. */
function spellings(said: readonly { text: string }[], from: number, to: number, room: number): Set<string> {
  let out = new Set([""]);
  for (let i = from; i < to; i++) {
    const next = new Set<string>();
    for (const p of out) for (const k of keys(said[i]!.text)) if (p.length + k.length <= room) next.add(p + k);
    out = next;
  }
  return out;
}

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length]!;
}

const digits = (s: string) => s.replace(/\D/g, "");

/**
 * How far words [from, to) are from `key`: 0 spelled exactly; 1 one letter off, allowed for a name
 * of four letters or more whose digits all came back ("T3PAO", "Jervis"), so "typo" is never T-3PO.
 */
function offBy(said: readonly { text: string }[], from: number, to: number, key: string): number {
  let best = Infinity;
  for (const s of spellings(said, from, to, key.length + 1)) {
    if (s === key) return 0;
    // A letter dropped is too little to go on ("T3P"), and one word that starts with the name is another word ("T3POs").
    if (key.length < 4 || s.length < key.length || (to - from === 1 && s.startsWith(key))) continue;
    if (digits(s) === digits(key) && distance(s, key) === 1) best = 1;
  }
  return best;
}

/** Routes what was said: T-3PO with the words after the phrase, or none with the text untouched. */
export function addressOf(text: string, phrases: readonly string[]): Addressed {
  const said = wordsOf(text);
  const names = [...new Set(phrases.map(nameKey).filter(Boolean))];
  for (let from = 0; from <= MAX_LEAD && from < said.length; from++) {
    // The exact name first, then one letter off. A tie goes to the span a recogniser closed with
    // punctuation, as it writes an address ("T3. Pv O. start it"), then to the shorter.
    let found: { to: number; cost: number; closed: boolean } | null = null;
    for (const key of names) {
      for (let to = from + 1; to <= said.length && to - from <= key.length + 1; to++) {
        const cost = offBy(said, from, to, key);
        if (cost > 1) continue;
        // "T-3PO's reply" is about T-3PO, not to it.
        if (/^['\u2019]s\b/i.test(text.slice(said[to - 1]!.end))) return { to: "none", text };
        const closed = /^\s*[,.:;!?]/.test(text.slice(said[to - 1]!.end));
        if (!found || cost < found.cost || (cost === found.cost && closed && !found.closed)) found = { to, cost, closed };
      }
    }
    if (found) return { to: "t3po", text: text.slice(said[found.to - 1]!.end).replace(/^[\s,.:;!?\-\u2013\u2014]+/, "").trim() };
    if (!LEAD.has(said[from]!.text.toLowerCase())) break;
  }
  return { to: "none", text };
}

/** The names in the phrases, as written, for the ear to learn to spell: "Hey Jarvis" gives "Jarvis". */
export function wakeNames(phrases: readonly string[]): string[] {
  const out = new Map<string, string>();
  for (const p of phrases) {
    const words = p.trim().split(/\s+/);
    let i = 0;
    while (i < words.length && LEAD.has(words[i]!.toLowerCase().replace(/[^a-z]/g, ""))) i++;
    const name = words.slice(i).join(" ").replace(/[,.:;!?]+$/, "");
    if (name && !out.has(nameKey(name))) out.set(nameKey(name), name);
  }
  return [...out.values()];
}

export const MAX_PHRASES = 8;
export const MAX_PHRASE_LENGTH = 40;

/** The phrases as the phone or a file gives them: trimmed, deduplicated, each naming someone. */
export function parseWakePhrases(input: unknown): { ok: true; phrases: string[] } | { ok: false; reason: string } {
  if (!Array.isArray(input)) return { ok: false, reason: "Send a list of phrases." };
  const out = new Map<string, string>();
  for (const raw of input) {
    if (typeof raw !== "string") return { ok: false, reason: "Each phrase is text." };
    const p = raw.trim().replace(/\s+/g, " ");
    if (!p) continue;
    if (p.length > MAX_PHRASE_LENGTH) return { ok: false, reason: `"${p.slice(0, 20)}..." is over ${MAX_PHRASE_LENGTH} characters.` };
    const key = nameKey(p);
    if (!key) return { ok: false, reason: `"${p}" names no one: add a name after it.` };
    if (key.length < 3) return { ok: false, reason: `"${p}" is too short to tell from ordinary words.` };
    const k = p.toLowerCase();
    if (!out.has(k)) out.set(k, p);
  }
  if (!out.size) return { ok: false, reason: "Keep at least one wake phrase." };
  if (out.size > MAX_PHRASES) return { ok: false, reason: `Keep at most ${MAX_PHRASES} wake phrases.` };
  return { ok: true, phrases: [...out.values()] };
}
