// Text helpers for the HUD. The hardware font is unverified beyond ASCII, so text folds to it
// unless the operator's glyphs answer says the font draws more (`fold`).
import { G2 } from "../surface/profile.ts";
import { extractHud, HUD_MAX_LINES } from "../t3/old-hud.ts";

const ASCII_MAP: Record<string, string> = {
  "‘": "'", "’": "'", "“": '"', "”": '"',
  "–": "-", "—": "-", "…": "...", " ": " ", "•": "-",
};

export function asciiOnly(s: string): string {
  return s
    .replace(/[‘’“”–—… •]/g, (c) => ASCII_MAP[c] ?? "?")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\n\x20-\x7e]/g, "?");
}

/**
 * The open mic's mark, U+25CF. The G2 font chain (@evenrealities/pretext 0.1.4: evenroster, its
 * Cyrillic and Greek, the CJK font, 102 emoji) has no microphone and no ear; this dot is in the
 * CJK font, 20 px wide.
 */
export const MIC_DOT = "\u25cf";
const MIC_DOT_PX = 20;

/** Beyond ASCII, what a font with the glyphs answer draws: Latin-1 letters, typographic punctuation and the mic's dot. */
const EXTRA = /[\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u25cf]/;

/** Text the font can draw: ASCII, plus `EXTRA` when `glyphs` says the font has it. */
export function fold(s: string, glyphs: boolean): string {
  if (!glyphs) return asciiOnly(s);
  return s.normalize("NFC").replace(/[^\n\x20-\x7e]/g, (c) => (EXTRA.test(c) ? c : asciiOnly(c)));
}

/** One line with runs of whitespace collapsed, folded as `fold` does. */
export const foldLine = (s: string, glyphs: boolean): string => fold(s, glyphs).replace(/\s+/g, " ").trim();

/** One line of ASCII with runs of whitespace collapsed. */
export const asciiLine = (s: string): string => foldLine(s, false);

const encoder = new TextEncoder();
/** UTF-8 bytes, which is what the bridge caps. Equal to the length for ASCII. */
export const byteLength = (s: string): number => (/^[\x00-\x7f]*$/.test(s) ? s.length : encoder.encode(s).length);

/** The longest prefix of whole chars within `max` bytes. */
function headBytes(s: string, max: number): string {
  if (byteLength(s) <= max) return s;
  let out = "";
  let n = 0;
  for (const c of s) {
    n += byteLength(c);
    if (n > max) break;
    out += c;
  }
  return out;
}

/** At most `max` bytes, on one line, folded. */
export function truncateBytes(s: string, max: number, glyphs = false): string {
  return headBytes(fold(s, glyphs).replace(/\n/g, " "), max);
}

export function fit(text: string, max: number): string {
  if (byteLength(text) <= max) return text;
  return headBytes(text, Math.max(0, max - 3)).trimEnd() + "...";
}

export function stripMarkdown(md: string): string {
  return md
    .replace(/\r\n?/g, "\n")
    .replace(/^ {0,3}(```|~~~).*(\n|$)/gm, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^ {0,3}#{1,6}\s+/gm, "")
    .replace(/^ {0,3}>\s?/gm, "")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/\*+/g, "")
    .replace(/`+/g, "")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * A reply as the glasses show it, from the reply as the agent wrote it, Markdown and all: the
 * digest's lines first when there is one, else an old reply's `HUD:` lines, then the rest.
 * `brief` keeps only those lines when there are any. Otherwise it is the whole reply, which a card
 * cuts to its first lines.
 */
export function outcomeFirst(replyText: string, brief = false, digest: readonly string[] | null = null): string {
  const { hud, body } = extractHud(replyText);
  const rest = stripMarkdown(body);
  const lead = digest ?? hud?.slice(0, HUD_MAX_LINES);
  if (!lead) return rest;
  return brief || !rest ? lead.join("\n") : `${lead.join("\n")}\n\n${rest}`;
}

// Widths are the G2 font's. They are device numbers no hardware answer changes, so they are read
// once here rather than threaded through every helper.
const ADVANCE = G2.advance;
export const SPACE_WIDTH = ADVANCE[0]!;
/** A char beyond ASCII counts as the widest ASCII char, so a line never overflows. */
const WIDE = Math.max(...ADVANCE);

/** Upper bound of the single-line pixel width of the text. */
export function textWidth(s: string): number {
  let px = 0;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    px += code < 32 ? 0 : code === 0x25cf ? MIC_DOT_PX : (ADVANCE[code - 32] ?? WIDE);
  }
  return px;
}

/** The text wrapped at spaces to `px`, as the glasses would at most; a word wider than a line is cut. */
export function wrap(text: string, px: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line: string | null = null;
    for (let word of para.split(" ")) {
      if (line !== null && textWidth(line + " " + word) <= px) {
        line += " " + word;
        continue;
      }
      if (line !== null) out.push(line);
      while (textWidth(word) > px) {
        let cut = 1;
        while (textWidth(word.slice(0, cut + 1)) <= px) cut++;
        out.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      line = word;
    }
    out.push(line ?? "");
  }
  return out;
}

/** Lines the text takes when wrapped at spaces to `px`. An upper bound, like `textWidth`. */
export const lineCount = (text: string, px: number): number => wrap(text, px).length;

/**
 * The text cut into pages of whole wrapped lines: at most `lines` lines and `maxBytes` bytes each,
 * with no page starting or ending on a blank line. Always at least one page.
 */
export function paginate(text: string, px: number, lines: number, maxBytes: number): string[] {
  const pages: string[][] = [[]];
  for (const line of wrap(text, px)) {
    const page = pages.at(-1)!;
    if (!page.length && !line.trim()) continue;
    const bytes = page.reduce((n, l) => n + byteLength(l) + 1, byteLength(line));
    if (page.length < lines && bytes <= maxBytes) page.push(line);
    else pages.push(line.trim() ? [line] : []);
  }
  const out = pages.map((p) => p.join("\n").trimEnd()).filter(Boolean);
  return out.length ? out : [""];
}

/** `left` and `right` on one line `px` wide, `right` pushed to the edge with spaces. `left` gives way. */
export function spread(left: string, right: string, px: number): string {
  if (!right) return fitWidth(left, px);
  const shown = fitWidth(left, px - textWidth(right) - 2 * SPACE_WIDTH);
  const gap = Math.floor((px - textWidth(shown) - textWidth(right)) / SPACE_WIDTH);
  return shown + " ".repeat(Math.max(2, gap)) + right;
}

/** The longest prefix that fits in `px`, ending in "..." when cut. */
export function fitWidth(s: string, px: number): string {
  if (textWidth(s) <= px) return s;
  let out = s;
  while (out && textWidth(out + "...") > px) out = out.slice(0, -1);
  return out.trimEnd() + "...";
}

/** `now`, `12m`, `3h`, `2d`. */
export function ago(iso: string, now: number): string {
  const m = Math.floor((now - Date.parse(iso)) / 60_000);
  if (!now || !(m >= 1)) return "now";
  if (m < 60) return `${m}m`;
  if (m < 24 * 60) return `${Math.floor(m / 60)}h`;
  return `${Math.floor(m / (24 * 60))}d`;
}
