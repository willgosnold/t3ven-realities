// The HUD digest: every message from the glasses asks for a short `HUD:` block, and the
// thread screen shows that block before the rest of the reply. Pure, no SDK or network.

export const HUD_MAX_LINES = 4;

/** Appended to every message sent from the glasses. */
export const HUD_SUFFIX = `

(Sent from smart glasses with a tiny screen. End your reply with this block, nothing after it:
HUD:
<1 to 4 lines, plain ASCII, each under 40 characters, outcome first, no markdown>)`;

export const withHudSuffix = (text: string): string => text.trimEnd() + HUD_SUFFIX;

/** The words the operator said, without the suffix the glasses added. */
export const withoutHudSuffix = (text: string): string => (text.endsWith(HUD_SUFFIX) ? text.slice(0, -HUD_SUFFIX.length) : text);

export interface HudSplit {
  /** The block's lines, cleaned for the hardware font. Null when the reply has no block. */
  hud: string[] | null;
  /** The reply without the block. */
  body: string;
}

const MARKER = /^[\s>*_#-]*\**\s*HUD\s*\**\s*(?:[:\-]\s*\**\s*(.*)|$)/i;
const FENCE = /^\s*(```|~~~)/;

const ASCII_FOLDS: Record<string, string> = {
  "‘": "'", "’": "'", "“": '"', "”": '"',
  "–": "-", "—": "-", "−": "-", "…": "...",
  "→": "->", "←": "<-", "✓": "ok", "✔": "ok", "✅": "ok",
  "✗": "x", "✘": "x", "❌": "x", " ": " ", "•": "-",
};

/** One HUD line as the glasses can show it: no markdown, no list bullet, ASCII only. */
function clean(line: string): string {
  return line
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]+/g, "")
    .replace(/^\s*(?:[-+>]|\d+[.)])\s+/, "")
    .replace(/[^\x20-\x7e]/g, (ch) => ASCII_FOLDS[ch] ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Splits a reply into its `HUD:` block and the rest. Takes the last marker, so a reply that
 * quotes the instruction earlier still yields the real block. Tolerates bold or heading
 * markers, text on the marker line, a code fence around the block, bullets, and a blank line
 * between the marker and its lines. Returns every line the model wrote; a screen shows the
 * first HUD_MAX_LINES.
 */
export function extractHud(reply: string): HudSplit {
  const lines = reply.replace(/\r\n?/g, "\n").split("\n");
  let at = -1;
  for (let i = lines.length - 1; i >= 0 && at < 0; i--) if (MARKER.test(lines[i]!)) at = i;
  if (at < 0) return { hud: null, body: reply.trim() };

  let start = at;
  if (start > 0 && FENCE.test(lines[start - 1]!)) start--;
  const inline = MARKER.exec(lines[at]!)![1] ?? "";
  const hud: string[] = [];
  if (clean(inline)) hud.push(clean(inline));
  let end = at + 1;
  let fenced = start < at;
  for (; end < lines.length; end++) {
    const raw = lines[end]!;
    if (FENCE.test(raw)) {
      if (fenced || hud.length > 0) {
        end++;
        break;
      }
      fenced = true;
      continue;
    }
    if (!raw.trim()) {
      if (hud.length > 0 && !fenced) break;
      continue;
    }
    if (/^\s*(?:---+|\*\*\*+)\s*$/.test(raw)) continue;
    const line = clean(raw);
    if (line) hud.push(line);
  }
  if (hud.length === 0) return { hud: null, body: reply.trim() };
  const body = [...lines.slice(0, start), ...lines.slice(end)].join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { hud, body };
}
