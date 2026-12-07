// A 5x7 bitmap font (8 rows with descenders) for printable ASCII, after the classic HD44780-style tables.
// Each glyph is five columns; bit 0 is the top row, bit 7 the descender row.
import { set, type Frame, type Level } from "./frame.ts";

const GLYPHS = `
00 00 00 00 00|00 00 5f 00 00|00 07 00 07 00|14 7f 14 7f 14|24 2a 7f 2a 12|23 13 08 64 62|36 49 55 22 50|00 05 03 00 00
00 1c 22 41 00|00 41 22 1c 00|14 08 3e 08 14|08 08 3e 08 08|00 50 30 00 00|08 08 08 08 08|00 60 60 00 00|20 10 08 04 02
3e 51 49 45 3e|00 42 7f 40 00|42 61 51 49 46|21 41 45 4b 31|18 14 12 7f 10|27 45 45 45 39|3c 4a 49 49 30|01 71 09 05 03
36 49 49 49 36|06 49 49 29 1e|00 36 36 00 00|00 56 36 00 00|08 14 22 41 00|14 14 14 14 14|00 41 22 14 08|02 01 51 09 06
32 49 79 41 3e|7e 11 11 11 7e|7f 49 49 49 36|3e 41 41 41 22|7f 41 41 22 1c|7f 49 49 49 41|7f 09 09 01 01|3e 41 41 51 32
7f 08 08 08 7f|00 41 7f 41 00|20 40 41 3f 01|7f 08 14 22 41|7f 40 40 40 40|7f 02 04 02 7f|7f 04 08 10 7f|3e 41 41 41 3e
7f 09 09 09 06|3e 41 51 21 5e|7f 09 19 29 46|46 49 49 49 31|01 01 7f 01 01|3f 40 40 40 3f|1f 20 40 20 1f|7f 20 18 20 7f
63 14 08 14 63|03 04 78 04 03|61 51 49 45 43|00 7f 41 41 00|02 04 08 10 20|00 41 41 7f 00|04 02 01 02 04|40 40 40 40 40
00 01 02 04 00|20 54 54 54 78|7f 48 44 44 38|38 44 44 44 20|38 44 44 48 7f|38 54 54 54 18|08 7e 09 01 02|18 a4 a4 a4 7c
7f 08 04 04 78|00 44 7d 40 00|40 80 84 7d 00|7f 10 28 44 00|00 41 7f 40 00|7c 04 18 04 78|7c 08 04 04 78|38 44 44 44 38
fc 24 24 24 18|18 24 24 24 fc|7c 08 04 04 08|48 54 54 54 20|04 3f 44 40 20|3c 40 40 20 7c|1c 20 40 20 1c|3c 40 30 40 3c
44 28 10 28 44|1c a0 a0 a0 7c|44 64 54 4c 44|00 08 36 41 00|00 00 7f 00 00|00 41 36 08 00|08 04 08 10 08`
  .trim()
  .split(/[|\n]/)
  .map((g) => g.trim().split(" ").map((b) => parseInt(b, 16)));

export const GLYPH_W = 5;
export const GLYPH_H = 8;

export interface Face {
  readonly scale: number;
  readonly cellW: number;
  readonly lineH: number;
}

/** 1x: 6x9 cells, the densest legible setting. 2x: 12x18 cells, about the stock font's size. */
export const SMALL: Face = { scale: 1, cellW: 6, lineH: 9 };
export const LARGE: Face = { scale: 2, cellW: 12, lineH: 18 };

const glyph = (ch: string) => GLYPHS[ch.charCodeAt(0) - 32] ?? GLYPHS[31]!; // unknown -> '?'

/** Draws one line of text; returns the x after the last glyph. Non-ASCII renders as '?'. */
export function drawText(f: Frame, x: number, y: number, text: string, level: Level, face: Face = SMALL): number {
  const s = face.scale;
  for (const ch of text) {
    glyph(ch).forEach((col, cx) => {
      for (let cy = 0; cy < GLYPH_H; cy++) {
        if (!((col >> cy) & 1)) continue;
        for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) set(f, x + cx * s + dx, y + cy * s + dy, level);
      }
    });
    x += face.cellW;
  }
  return x;
}

export const textWidth = (text: string, face: Face = SMALL) => text.length * face.cellW;

/** Word-wraps text to `cols` columns. Newlines start a paragraph; words longer than a line are split. */
export function wrap(text: string, cols: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (let word of para.split(/\s+/).filter(Boolean)) {
      while (word.length > cols) {
        if (line) lines.push(line), (line = "");
        lines.push(word.slice(0, cols));
        word = word.slice(cols);
      }
      if (!line) line = word;
      else if (line.length + 1 + word.length <= cols) line += " " + word;
      else lines.push(line), (line = word);
    }
    lines.push(line);
  }
  return lines;
}

/** How a face fits a box: columns, rows, and the wrapped lines that fill the first screen. */
export function fit(text: string, boxW: number, boxH: number, face: Face) {
  const cols = Math.floor(boxW / face.cellW);
  const rows = Math.floor(boxH / face.lineH);
  const lines = wrap(text, cols).slice(0, rows);
  return { cols, rows, lines, chars: lines.reduce((n, l) => n + l.length, 0) };
}
