// The HUD digest: every message from the glasses asks for a short `HUD:` block, and the
// thread screen shows that block before the rest of the reply. Under it the agent may add up
// to three `NEXT:` replies the operator could send now, which become menu rows a tap sends.
// Pure, no SDK or network.

export const HUD_MAX_LINES = 4;
/** At most this many `NEXT:` options. A block with more is malformed and gives none. */
export const NEXT_MAX = 3;
/** An option longer than this is not a short reply, so its block gives none. */
export const NEXT_MAX_CHARS = 120;

/** Appended to every message sent from the glasses. */
export const HUD_SUFFIX = `

(Sent from smart glasses with a tiny screen. End your reply with this block, nothing after it:
HUD:
<1 to 4 lines, plain ASCII, each under 40 characters, outcome first, no markdown>
NEXT:
<0 to 3 lines: replies I would likely send you now, each short, in my words and ready to send. Never make up a name, URL or value I have not given. Omit NEXT: if none fits>)`;

/** Suffixes earlier builds sent, newest first, so their messages still show without them. */
export const OLD_HUD_SUFFIXES = [`

(Sent from smart glasses with a tiny screen. End your reply with this block, nothing after it:
HUD:
<1 to 4 lines, plain ASCII, each under 40 characters, outcome first, no markdown>)`];

export const withHudSuffix = (text: string): string => text.trimEnd() + HUD_SUFFIX;

/** The words the operator said, without the suffix the glasses added. */
export function withoutHudSuffix(text: string): string {
  const suffix = [HUD_SUFFIX, ...OLD_HUD_SUFFIXES].find((s) => text.endsWith(s));
  return suffix ? text.slice(0, -suffix.length) : text;
}

export interface HudSplit {
  /** The block's lines, cleaned for the hardware font. Null when the reply has no block. */
  hud: string[] | null;
  /** The `NEXT:` options, cleaned. Empty when there are none or the block is malformed. */
  next: string[];
  /** The reply without the block. */
  body: string;
}

const MARKER = /^[\s>*_#-]*\**\s*HUD\s*\**\s*(?:[:\-]\s*\**\s*(.*)|$)/i;
/** Alone on its line, so a HUD line such as `Next: open a PR` stays a HUD line. */
const NEXT_MARKER = /^[\s>*_#-]*\**\s*NEXT\s*\**\s*:?\s*\**\s*$/i;
const FENCE = /^\s*(```|~~~)/;
const RULE = /^\s*(?:---+|\*\*\*+)\s*$/;
/** What an agent writes when it has no option to offer. */
const NONE = /^(?:none|n\/a|-|nothing)\.?$/i;
/** `<url>`, `[name]`, `t3ven-...` or a trailing `URL is:`: a reply the operator cannot send as it stands. */
const PLACEHOLDER = /<[^<>]+>|\[[^\]]+\]|\.\.\.|:$/;

const ASCII_FOLDS: Record<string, string> = {
  "‘": "'", "’": "'", "“": '"', "”": '"',
  "–": "-", "—": "-", "−": "-", "…": "...",
  "→": "->", "←": "<-", "✓": "ok", "✔": "ok", "✅": "ok",
  "✗": "x", "✘": "x", "❌": "x", " ": " ", "•": "-",
};

/** One HUD line as the glasses can show it: no markdown, no list bullet, ASCII only. */
function clean(line: string): string {
  return line
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`+|\*\*+/g, "")
    .replace(/(^|\s)[*_](?=\S)([^*_]*?\S)[*_](?=\s|$|[.,:;!?])/g, "$1$2")
    .replace(/^\s*(?:[-+>]|\d+[.)])\s+/, "")
    .replace(/[^\x20-\x7e]/g, (ch) => ASCII_FOLDS[ch] ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

/** An option as the operator would send it: cleaned, without the quotes a model may put round it. */
const option = (line: string): string => clean(line).replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1").trim();

/**
 * Reads lines from `from` up to a blank line, a fence or a stop marker, the way a block's lines
 * run. `fenced` says a fence opened the block, so blank lines inside it do not end it. Returns
 * the cleaned lines, the index after the block, and whether it ended on `stop`.
 */
function blockLines(lines: string[], from: number, fenced: boolean, first: string, stop: RegExp | null) {
  const out: string[] = first ? [first] : [];
  let end = from;
  for (; end < lines.length; end++) {
    const raw = lines[end]!;
    if (stop?.test(raw)) return { out, end, stopped: true, fenced };
    if (FENCE.test(raw)) {
      if (fenced || out.length > 0) return { out, end: end + 1, stopped: false, fenced: false };
      fenced = true;
      continue;
    }
    if (!raw.trim()) {
      if (out.length > 0 && !fenced) break;
      continue;
    }
    if (RULE.test(raw)) continue;
    const line = clean(raw);
    if (line) out.push(line);
  }
  return { out, end, stopped: false, fenced };
}

/**
 * Splits a reply into its `HUD:` block, its `NEXT:` options and the rest. Takes the last HUD
 * marker, so a reply that quotes the instruction earlier still yields the real block. Tolerates
 * bold or heading markers, text on the marker line, a code fence around the block, bullets, and
 * a blank line between the marker and its lines. Returns every HUD line the model wrote; a
 * screen shows the first HUD_MAX_LINES.
 *
 * `NEXT:` counts only right after the HUD lines. Its options are strict: one to NEXT_MAX lines
 * of at most NEXT_MAX_CHARS, with nothing after them. Anything else gives no options, and the
 * HUD block still stands. An option with a placeholder in it is dropped alone. The NEXT block
 * never shows in the body.
 */
export function extractHud(reply: string): HudSplit {
  const lines = reply.replace(/\r\n?/g, "\n").split("\n");
  let at = -1;
  for (let i = lines.length - 1; i >= 0 && at < 0; i--) if (MARKER.test(lines[i]!)) at = i;
  if (at < 0) return { hud: null, next: [], body: reply.trim() };

  const start = at > 0 && FENCE.test(lines[at - 1]!) ? at - 1 : at;
  const head = blockLines(lines, at + 1, start < at, clean(MARKER.exec(lines[at]!)![1] ?? ""), NEXT_MARKER);
  if (head.out.length === 0) return { hud: null, next: [], body: reply.trim() };

  let end = head.end;
  let next: string[] = [];
  let nextAt = head.stopped ? head.end : -1;
  if (nextAt < 0) {
    let j = end;
    while (j < lines.length && (!lines[j]!.trim() || FENCE.test(lines[j]!))) j++;
    if (j < lines.length && NEXT_MARKER.test(lines[j]!)) nextAt = j;
  }
  if (nextAt >= 0) {
    const fenced = head.stopped && head.fenced;
    const tail = blockLines(lines, nextAt + 1, fenced, "", null);
    end = tail.end;
    const rest = lines.slice(end).filter((l) => l.trim() && !FENCE.test(l));
    const options = tail.out.map(option).filter((o) => !NONE.test(o));
    const wellFormed = rest.length === 0 && options.length <= NEXT_MAX && options.every((o) => o && o.length <= NEXT_MAX_CHARS);
    next = wellFormed ? options.filter((o) => !PLACEHOLDER.test(o)) : [];
  }
  const body = [...lines.slice(0, start), ...lines.slice(end)].join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { hud: head.out, next, body };
}
