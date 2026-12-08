// An address is the first words of what was said. "Hey T-3PO, start a thread" goes to T-3PO as
// "start a thread"; words with no address go where they were already going. Every microphone and
// text field the app owns or hooks asks here: the voice page, pocket's words field, and the
// gateway's /v1/say door. The phrases are the operator's, kept with the gateway (docs/WAKE.md).

/** What the operator said, routed. A T-3PO `text` of "" is a bare address: a name and nothing else. */
export type Addressed = { readonly to: "t3po"; readonly text: string } | { readonly to: "none"; readonly text: string };

export const WAKE_DEFAULTS: readonly string[] = ["Hey T-3PO", "T-3PO"];

/** Words that may come before a name and are no part of it: filler and greetings. */
const LEAD = new Set(["um", "umm", "uh", "uhm", "er", "erm", "ah", "hmm", "mm", "okay", "ok", "so", "well", "oh", "alright", "hey", "hi", "hello", "yo"]);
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

/** Whether words [from, to) of `said` can spell `key` exactly. */
function spells(said: readonly { text: string }[], from: number, to: number, key: string): boolean {
  let prefixes = new Set([""]);
  for (let i = from; i < to; i++) {
    const next = new Set<string>();
    for (const p of prefixes) for (const k of keys(said[i]!.text)) if (key.startsWith(p + k)) next.add(p + k);
    if (!next.size) return false;
    prefixes = next;
  }
  return prefixes.has(key);
}

/** Routes what was said: T-3PO with the words after the phrase, or none with the text untouched. */
export function addressOf(text: string, phrases: readonly string[]): Addressed {
  const said = wordsOf(text);
  const names = [...new Set(phrases.map(nameKey).filter(Boolean))];
  for (let from = 0; from <= MAX_LEAD && from < said.length; from++) {
    for (const key of names) {
      for (let to = from + 1; to <= said.length && to - from <= key.length; to++) {
        if (!spells(said, from, to, key)) continue;
        const rest = text.slice(said[to - 1]!.end);
        // "T-3PO's reply" is about T-3PO, not to it.
        if (/^['’]s\b/i.test(rest)) continue;
        return { to: "t3po", text: rest.replace(/^[\s,.:;!?\-–—]+/, "").trim() };
      }
    }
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
