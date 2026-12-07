// A 576x288 framebuffer of 16 grey levels, cut into image tiles. Pure: no SDK, no DOM.

export type Level = number; // 0..15, 0 is off (transparent on the glasses)

export const SCREEN_W = 576;
export const SCREEN_H = 288;
export const TILE_MAX_W = 288;
export const TILE_MAX_H = 144;

export interface Frame {
  readonly w: number;
  readonly h: number;
  readonly px: Uint8Array;
}

export interface Tile {
  readonly id: number;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export const QUADRANTS: readonly Tile[] = [
  { id: 11, name: "tile-tl", x: 0, y: 0, w: 288, h: 144 },
  { id: 12, name: "tile-tr", x: 288, y: 0, w: 288, h: 144 },
  { id: 13, name: "tile-bl", x: 0, y: 144, w: 288, h: 144 },
  { id: 14, name: "tile-br", x: 288, y: 144, w: 288, h: 144 },
];

export const newFrame = (w = SCREEN_W, h = SCREEN_H): Frame => ({ w, h, px: new Uint8Array(w * h) });

/** Maps an 8-bit grey value to the nearest of 16 levels. */
export const quantize = (grey: number): Level => Math.round((Math.min(255, Math.max(0, grey)) * 15) / 255);

/** The 8-bit grey a level is sent as, so that quantize(toGrey(l)) === l. */
export const toGrey = (level: Level): number => level * 17;

export function rect(f: Frame, x: number, y: number, w: number, h: number, level: Level) {
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const x1 = Math.min(f.w, x + w);
  const y1 = Math.min(f.h, y + h);
  for (let yy = y0; yy < y1; yy++) f.px.fill(level, yy * f.w + x0, yy * f.w + x1);
}

export function set(f: Frame, x: number, y: number, level: Level) {
  if (x >= 0 && y >= 0 && x < f.w && y < f.h) f.px[y * f.w + x] = level;
}

/** The tile's pixels, row-major, one level per byte. */
export function crop(f: Frame, t: Tile): Uint8Array {
  const out = new Uint8Array(t.w * t.h);
  for (let y = 0; y < t.h; y++) out.set(f.px.subarray((t.y + y) * f.w + t.x, (t.y + y) * f.w + t.x + t.w), y * t.w);
  return out;
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Indices of tiles whose pixels differ from what the glasses show. null means unknown, so it is sent. */
export function changedTiles(shown: readonly (Uint8Array | null)[], next: readonly Uint8Array[]): number[] {
  return next.flatMap((px, i) => {
    const prev = shown[i];
    return prev && same(prev, px) ? [] : [i];
  });
}

/** Two pixels per byte, high nibble first: the 4-bit form the glasses store. */
export function pack4(levels: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.ceil(levels.length / 2));
  for (let i = 0; i < levels.length; i += 2) out[i >> 1] = ((levels[i]! & 15) << 4) | ((levels[i + 1] ?? 0) & 15);
  return out;
}

/**
 * Size of an LZ4 block encoding of `src` (greedy, 64 KB window, 4-byte hash).
 * Close to what a fast LZ4 encoder emits; used only to estimate transfer cost.
 */
export function lz4Size(src: Uint8Array): number {
  const n = src.length;
  if (n < 13) return n + 1;
  const table = new Int32Array(1 << 16).fill(-1);
  const read32 = (i: number) => (src[i]! | (src[i + 1]! << 8) | (src[i + 2]! << 16) | (src[i + 3]! << 24)) >>> 0;
  const hash = (v: number) => Math.imul(v, 2654435761) >>> 16;
  const lenBytes = (len: number) => (len >= 15 ? 1 + Math.floor((len - 15) / 255) : 0);
  let size = 0;
  let anchor = 0;
  let i = 0;
  const limit = n - 12;
  while (i < limit) {
    const v = read32(i);
    const h = hash(v);
    const ref = table[h]!;
    table[h] = i;
    if (ref < 0 || i - ref > 0xffff || read32(ref) !== v) {
      i++;
      continue;
    }
    let len = 4;
    while (i + len < n - 5 && src[ref + len] === src[i + len]) len++;
    const lit = i - anchor;
    size += 1 + lenBytes(lit) + lit + 2 + lenBytes(len - 4);
    i += len;
    anchor = i;
  }
  const lit = n - anchor;
  return size + 1 + lenBytes(lit) + lit;
}

/**
 * Estimated milliseconds for one image update on G2 hardware. A model, not a measurement:
 * fixed cost plus the LZ4-compressed 4-bit pixels at a link rate. Fit to the one published
 * hardware run (g2-engine link-probe, 2026-10-09): a flat 24x24 tile took 149 ms and a
 * 288x144 noise tile (20,736 incompressible bytes) took 3,264 ms.
 */
export const HW_FIXED_MS = 150;
export const HW_MS_PER_BYTE = 0.15;
export const estimateMs = (levels: Uint8Array) => Math.round(HW_FIXED_MS + HW_MS_PER_BYTE * lz4Size(pack4(levels)));
