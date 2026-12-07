import { describe, expect, test } from "bun:test";
import { drawText, fit, LARGE, SMALL, wrap } from "./font.ts";
import { changedTiles, crop, estimateMs, lz4Size, newFrame, pack4, QUADRANTS, quantize, rect, toGrey } from "./frame.ts";
import { bench, fleet } from "./scenes.ts";

describe("quantize", () => {
  test("maps 0..255 onto 16 levels and round-trips every level", () => {
    expect(quantize(0)).toBe(0);
    expect(quantize(255)).toBe(15);
    expect(quantize(-20)).toBe(0);
    expect(quantize(300)).toBe(15);
    for (let l = 0; l < 16; l++) expect(quantize(toGrey(l))).toBe(l);
  });

  test("is monotonic and uses every level", () => {
    const levels = Array.from({ length: 256 }, (_, g) => quantize(g));
    expect(levels.every((l, i) => i === 0 || l >= levels[i - 1]!)).toBe(true);
    expect(new Set(levels).size).toBe(16);
  });
});

describe("tiles", () => {
  test("four quadrants cover the screen exactly once", () => {
    const f = newFrame();
    f.px.forEach((_, i) => (f.px[i] = i % 16));
    const total = QUADRANTS.reduce((n, t) => n + crop(f, t).length, 0);
    expect(total).toBe(576 * 288);
    const br = crop(f, QUADRANTS[3]!);
    expect(br[0]).toBe(f.px[144 * 576 + 288]);
  });

  test("only tiles whose pixels changed are dirty; unknown tiles are always sent", () => {
    const a = newFrame();
    const b = newFrame();
    rect(b, 300, 150, 4, 4, 9);
    const shown = QUADRANTS.map((t) => crop(a, t));
    const next = QUADRANTS.map((t) => crop(b, t));
    expect(changedTiles(shown, next)).toEqual([3]);
    expect(changedTiles(shown, shown.map((p) => p.slice()))).toEqual([]);
    expect(changedTiles([null, shown[1]!, null, shown[3]!], shown)).toEqual([0, 2]);
  });

  test("a fleet tick only dirties the right-hand tiles", () => {
    const shown = QUADRANTS.map((t) => crop(fleet(0), t));
    const next = QUADRANTS.map((t) => crop(fleet(1), t));
    expect(changedTiles(shown, next)).toEqual([1, 3]);
  });

  test("every bench tick dirties all four tiles, so it measures full frames", () => {
    const view = { n: 0, tileMed: null, frameMed: null, textMed: null, estMed: null, fails: 0 };
    for (let tick = 1; tick < 40; tick++) {
      const shown = QUADRANTS.map((t) => crop(bench(tick - 1, view), t));
      expect(changedTiles(shown, QUADRANTS.map((t) => crop(bench(tick, view), t)))).toEqual([0, 1, 2, 3]);
    }
  });
});

describe("transfer estimate", () => {
  test("packs two levels per byte, high nibble first", () => {
    expect([...pack4(new Uint8Array([1, 2, 15, 0, 7]))]).toEqual([0x12, 0xf0, 0x70]);
  });

  test("flat tiles compress to almost nothing and noise does not compress", () => {
    const flat = new Uint8Array(288 * 144 / 2);
    expect(lz4Size(flat)).toBeLessThan(200);
    let seed = 1;
    const noise = flat.map(() => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 24));
    expect(lz4Size(noise)).toBeGreaterThan(noise.length);
  });

  test("reproduces the published hardware endpoints within 15%", () => {
    const blank = new Uint8Array(24 * 24);
    expect(estimateMs(blank)).toBeGreaterThan(149 * 0.85);
    expect(estimateMs(blank)).toBeLessThan(149 * 1.15);
    let seed = 7;
    const noise = new Uint8Array(288 * 144).map(() => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 28));
    expect(estimateMs(noise)).toBeGreaterThan(3264 * 0.85);
    expect(estimateMs(noise)).toBeLessThan(3264 * 1.15);
  });
});

describe("font", () => {
  test("wraps on words, keeps paragraphs, and splits words longer than a line", () => {
    expect(wrap("the quick brown fox", 10)).toEqual(["the quick", "brown fox"]);
    expect(wrap("a\n\nb", 10)).toEqual(["a", "", "b"]);
    expect(wrap("abcdefghijkl", 5)).toEqual(["abcde", "fghij", "kl"]);
    expect(wrap("abcdefghijkl", 5).every((l) => l.length <= 5)).toBe(true);
  });

  test("fit counts the cells and characters of the first screen", () => {
    const small = fit("word ".repeat(2000), 572, 286, SMALL);
    expect([small.cols, small.rows]).toEqual([95, 31]);
    expect(small.lines).toHaveLength(31);
    const large = fit("word ".repeat(2000), 572, 286, LARGE);
    expect([large.cols, large.rows]).toEqual([47, 15]);
    expect(large.chars).toBeLessThan(small.chars / 3);
  });

  test("draws glyphs at the requested level inside their cell, and advances one cell per char", () => {
    const f = newFrame(40, 20);
    expect(drawText(f, 1, 1, "Hi", 9)).toBe(1 + 2 * SMALL.cellW);
    const lit = [...f.px.entries()].filter(([, v]) => v > 0);
    expect(lit.length).toBeGreaterThan(10);
    expect(lit.every(([, v]) => v === 9)).toBe(true);
    expect(lit.every(([i]) => i % 40 >= 1 && i % 40 < 13 && Math.floor(i / 40) >= 1 && Math.floor(i / 40) < 9)).toBe(true);
  });

  test("descenders drop below the baseline; a scale-2 face doubles every pixel", () => {
    const rows = (s: string, face = SMALL) => {
      const f = newFrame(30, 30);
      drawText(f, 0, 0, s, 15, face);
      return [...f.px.entries()].filter(([, v]) => v).map(([i]) => Math.floor(i / 30));
    };
    expect(Math.max(...rows("p"))).toBe(7);
    expect(Math.max(...rows("a"))).toBe(6);
    expect(Math.max(...rows("p", LARGE))).toBe(15);
    expect(rows("x", LARGE).length).toBe(4 * rows("x").length);
  });

  test("non-ASCII renders as the fallback glyph", () => {
    const draw = (s: string) => {
      const f = newFrame(10, 10);
      drawText(f, 0, 0, s, 15);
      return [...f.px];
    };
    expect(draw("é")).toEqual(draw("?"));
  });
});
