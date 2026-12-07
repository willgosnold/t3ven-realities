// Text helpers for the HUD. The hardware font is unverified beyond ASCII, so everything folds to it.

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

/** One line of ASCII with runs of whitespace collapsed. */
export const asciiLine = (s: string): string => asciiOnly(s).replace(/\s+/g, " ").trim();

/** At most `max` bytes, on one line. ASCII after folding, so bytes equal chars. */
export function truncateBytes(s: string, max: number): string {
  const clean = asciiOnly(s).replace(/\n/g, " ");
  return clean.length <= max ? clean : clean.slice(0, max);
}

export function fit(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - 3)).trimEnd() + "...";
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

// Advance widths in px of ASCII 32..126 in the G2 font, from @evenrealities/pretext 0.1.4
// (getAdvW / 16). Kerning only narrows text, so sums are an upper bound on the drawn width.
const ADVANCE = [
  5, 4, 6, 15, 13, 14, 16, 4, 7, 7, 8, 10, 5, 10, 5, 8, 12, 8, 12, 12, 13, 12, 12, 13, 12, 12, 4, 5, 10, 10, 10, 12,
  17, 14, 12, 12, 12, 11, 11, 12, 12, 6, 9, 12, 10, 16, 12, 12, 12, 12, 12, 12, 12, 12, 14, 16, 14, 14, 13, 7, 8, 7,
  10, 9, 0, 12, 11, 11, 11, 11, 10, 11, 11, 4, 7, 10, 4, 16, 11, 11, 11, 11, 8, 11, 8, 12, 12, 16, 12, 12, 10, 9, 4,
  9, 16,
];
export const SPACE_WIDTH = ADVANCE[0]!;

/** Upper bound of the single-line pixel width of ASCII text. */
export function textWidth(s: string): number {
  let px = 0;
  for (let i = 0; i < s.length; i++) px += ADVANCE[s.charCodeAt(i) - 32] ?? 0;
  return px;
}

/** Lines the text takes when wrapped at spaces to `px`. An upper bound, like `textWidth`. */
export function lineCount(text: string, px: number): number {
  let lines = 0;
  for (const para of text.split("\n")) {
    let width = -SPACE_WIDTH;
    lines++;
    for (const word of para.split(" ")) {
      const w = textWidth(word);
      if (width + SPACE_WIDTH + w <= px) width += SPACE_WIDTH + w;
      else {
        lines += width < 0 ? Math.floor(w / px) : 1 + Math.floor(w / px);
        width = w % px;
      }
    }
  }
  return lines;
}

/** The longest prefix that fits in `px`, ending in "..." when cut. */
export function fitWidth(s: string, px: number): string {
  if (textWidth(s) <= px) return s;
  let out = s;
  while (out && textWidth(out + "...") > px) out = out.slice(0, -1);
  return out.trimEnd() + "...";
}
