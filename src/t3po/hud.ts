// Old HUD blocks. Builds before the digest service asked every agent turn sent from the glasses
// to end with a `HUD:` block and up to three `NEXT:` replies. Nothing asks for one now, but
// threads on the server still hold such replies and messages. This reads them for display only:
// the block is hidden from the body and its lines may stand as that reply's digest, and the
// NEXT lines are dropped. Pure, no SDK or network.

export const HUD_MAX_LINES = 4;

/** The suffixes earlier builds added to the operator's words, newest first, so those messages still show without them. */
export const OLD_HUD_SUFFIXES = [`

(Sent from smart glasses with a tiny screen. End your reply with this block, nothing after it:
HUD:
<1 to 4 lines, plain ASCII, each under 40 characters, outcome first, no markdown>
NEXT:
<0 to 3 lines: replies I would likely send you now, each short, in my words and ready to send. Never make up a name, URL or value I have not given. Omit NEXT: if none fits>)`, `

(Sent from smart glasses with a tiny screen. End your reply with this block, nothing after it:
HUD:
<1 to 4 lines, plain ASCII, each under 40 characters, outcome first, no markdown>)`];

/** The words the operator said, without the suffix the glasses added. */
export function withoutHudSuffix(text: string): string {
  const suffix = OLD_HUD_SUFFIXES.find((s) => text.endsWith(s));
  return suffix ? text.slice(0, -suffix.length) : text;
}

export interface HudSplit {
  /** The block's lines, cleaned for the hardware font. Null when the reply has no block. */
  hud: string[] | null;
  /** The reply without the block. */
  body: string;
}

const MARKER = /^[\s>*_#-]*\**\s*HUD\s*\**\s*(?:[:\-]\s*\**\s*(.*)|$)/i;
/** Alone on its line, so a HUD line such as `Next: open a PR` stays a HUD line. */
const NEXT_MARKER = /^[\s>*_#-]*\**\s*NEXT\s*\**\s*:?\s*\**\s*$/i;
const FENCE = /^\s*(```|~~~)/;
const RULE = /^\s*(?:---+|\*\*\*+)\s*$/;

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
 * Splits a reply into its `HUD:` block and the rest. Takes the last HUD marker, so a reply that
 * quotes the instruction earlier still yields the real block. Tolerates bold or heading markers,
 * text on the marker line, a code fence around the block, bullets, and a blank line between the
 * marker and its lines. Returns every HUD line the model wrote; a screen shows the first
 * HUD_MAX_LINES. A `NEXT:` block right after the HUD lines is dropped with it, whatever its shape.
 */
export function extractHud(reply: string): HudSplit {
  const lines = reply.replace(/\r\n?/g, "\n").split("\n");
  let at = -1;
  for (let i = lines.length - 1; i >= 0 && at < 0; i--) if (MARKER.test(lines[i]!)) at = i;
  if (at < 0) return { hud: null, body: reply.trim() };

  const start = at > 0 && FENCE.test(lines[at - 1]!) ? at - 1 : at;
  const head = blockLines(lines, at + 1, start < at, clean(MARKER.exec(lines[at]!)![1] ?? ""), NEXT_MARKER);
  if (head.out.length === 0) return { hud: null, body: reply.trim() };

  let end = head.end;
  let nextAt = head.stopped ? head.end : -1;
  if (nextAt < 0) {
    let j = end;
    while (j < lines.length && (!lines[j]!.trim() || FENCE.test(lines[j]!))) j++;
    if (j < lines.length && NEXT_MARKER.test(lines[j]!)) nextAt = j;
  }
  if (nextAt >= 0) end = blockLines(lines, nextAt + 1, head.stopped && head.fenced, "", null).end;
  const body = [...lines.slice(0, start), ...lines.slice(end)].join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { hud: head.out, body };
}
