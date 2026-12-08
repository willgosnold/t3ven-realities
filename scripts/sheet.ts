#!/usr/bin/env bun
// The contact sheet: every screen in every state that matters, shot from the real simulator and
// joined into one image with a label under each. The states are the table in
// src/dev/sheet-states.ts; `dev/sheet.html` paints each one through the real renderer.
//
//   bun scripts/sheet.ts                                  # docs/shots/sheet/sheet.png
//   bun scripts/sheet.ts --only '^now-' --out /tmp/now.png --cols 3
//   bun scripts/sheet.ts --shots /tmp/sheet               # also keep each shot
//   bun scripts/sheet.ts --menus list --out /tmp/lists.png  # menus as lists, not as the profile says
//
// It takes the checkout's simulator (`sim.ts`) for itself and brings it down when done.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { deflateSync, inflateSync } from "node:zlib";
import { drawText, LARGE } from "../src/labs/canvas/font.ts";
import { newFrame } from "../src/labs/canvas/frame.ts";
import { SHEET } from "../src/dev/sheet-states.ts";
import { repoRoot } from "./lib/tag.ts";

const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const only = new RegExp(option("only") ?? "");
const out = resolve(repoRoot, option("out") ?? "docs/shots/sheet/sheet.png");
const cols = Number(option("cols") ?? 4);
const shotsDir = option("shots");
const rows = SHEET.filter((s) => only.test(s.name));
if (!rows.length) throw new Error(`no state matches ${only}`);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sim = (...a: string[]) => {
  const r = spawnSync("bun", [join(repoRoot, "scripts/sim.ts"), ...a], { cwd: repoRoot, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`sim.ts ${a[0]} failed: ${r.stderr}`);
  return r.stdout;
};

// ---------------------------------------------------------------- control

let want = "";
let painted = "";
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/painted") painted = url.searchParams.get("name") ?? "";
    return new Response(url.pathname === "/want" ? want : "ok", { headers: { "access-control-allow-origin": "*" } });
  },
});

async function until(what: string, check: () => boolean, ms = 20_000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(50);
  }
}

// ---------------------------------------------------------------- png

interface Image {
  w: number;
  h: number;
  rgb: Uint8Array;
}

/** An 8-bit, non-interlaced PNG, grey or RGB with or without alpha, as RGB. */
function decodePng(buf: Uint8Array): Image {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let w = 0, h = 0, type = 0;
  const idat: Uint8Array[] = [];
  for (let at = 8; at < buf.length;) {
    const len = view.getUint32(at);
    const kind = String.fromCharCode(...buf.subarray(at + 4, at + 8));
    const data = buf.subarray(at + 8, at + 8 + len);
    if (kind === "IHDR") {
      w = view.getUint32(at + 8);
      h = view.getUint32(at + 12);
      type = data[9]!;
      if (data[8] !== 8 || data[12] !== 0) throw new Error("only 8-bit non-interlaced PNG");
    }
    if (kind === "IDAT") idat.push(data);
    at += 12 + len;
  }
  const channels = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[type];
  if (!channels) throw new Error(`PNG colour type ${type} not handled`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * channels;
  const px = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)]!;
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? px[y * stride + x - channels]! : 0;
      const b = y > 0 ? px[(y - 1) * stride + x]! : 0;
      const c = x >= channels && y > 0 ? px[(y - 1) * stride + x - channels]! : 0;
      const p = a + b - c;
      const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter]!;
      px[y * stride + x] = (line[x]! + pred) & 255;
    }
  }
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const s = px.subarray(i * channels, i * channels + channels);
    // The simulator draws lit pixels in alpha, so the image lands on black as the glasses show it.
    const alpha = channels % 2 === 0 ? s[channels - 1]! / 255 : 1;
    const c = channels < 3 ? [s[0]!, s[0]!, s[0]!] : [s[0]!, s[1]!, s[2]!];
    rgb.set(c.map((v) => Math.round(v * alpha)), i * 3);
  }
  return { w, h, rgb };
}

function encodePng(img: Image): Uint8Array {
  const raw = new Uint8Array(img.h * (img.w * 3 + 1));
  for (let y = 0; y < img.h; y++) raw.set(img.rgb.subarray(y * img.w * 3, (y + 1) * img.w * 3), y * (img.w * 3 + 1) + 1);
  const chunk = (kind: string, data: Uint8Array) => {
    const body = Buffer.concat([Buffer.from(kind, "ascii"), data]);
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(Bun.hash.crc32(body) >>> 0);
    return Buffer.concat([head, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.w, 0);
  ihdr.writeUInt32BE(img.h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", new Uint8Array())]);
}

// ---------------------------------------------------------------- sheet

const SHOT_W = 576, SHOT_H = 288, GAP = 16, LABEL_H = 34;
const BG = [24, 24, 24], FRAME = [70, 70, 70], INK = [200, 200, 200];

function compose(shots: { label: string; img: Image }[]): Image {
  const n = Math.min(cols, shots.length);
  const lines = Math.ceil(shots.length / n);
  const w = GAP + n * (SHOT_W + GAP);
  const h = GAP + lines * (SHOT_H + LABEL_H + GAP);
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) rgb.set(BG, i * 3);
  const put = (x: number, y: number, c: number[]) => x >= 0 && y >= 0 && x < w && y < h && rgb.set(c, (y * w + x) * 3);
  shots.forEach(({ label, img }, i) => {
    const x0 = GAP + (i % n) * (SHOT_W + GAP);
    const y0 = GAP + Math.floor(i / n) * (SHOT_H + LABEL_H + GAP);
    for (let x = -1; x <= SHOT_W; x++) put(x0 + x, y0 - 1, FRAME), put(x0 + x, y0 + SHOT_H, FRAME);
    for (let y = -1; y <= SHOT_H; y++) put(x0 - 1, y0 + y, FRAME), put(x0 + SHOT_W, y0 + y, FRAME);
    for (let y = 0; y < Math.min(SHOT_H, img.h); y++) {
      rgb.set(img.rgb.subarray(y * img.w * 3, y * img.w * 3 + Math.min(SHOT_W, img.w) * 3), ((y0 + y) * w + x0) * 3);
    }
    const ink = newFrame(SHOT_W, LABEL_H);
    drawText(ink, 0, 10, label, 15, LARGE);
    for (let y = 0; y < LABEL_H; y++) for (let x = 0; x < SHOT_W; x++) if (ink.px[y * SHOT_W + x]) put(x0 + x, y0 + SHOT_H + y, INK);
  });
  return { w, h, rgb };
}

// ---------------------------------------------------------------- run

const started = Date.now();
if (JSON.parse(sim("status")) !== null) console.error("note: taking over this checkout's simulator");
sim("down");
try {
  const menus = option("menus");
  sim("up", "--fake", "all", "--path", `/dev/sheet.html?ctl=${server.port}${menus ? `&menus=${menus}` : ""}`);
  const { simPort } = JSON.parse(readFileSync(join(repoRoot, ".sim/state.json"), "utf8")) as { simPort: number };
  const shots: { label: string; img: Image }[] = [];
  for (const row of rows) {
    want = row.name;
    await until(`a paint of ${row.name}`, () => painted === row.name);
    await sleep(300);
    const png = new Uint8Array(await (await fetch(`http://127.0.0.1:${simPort}/api/screenshot/glasses`)).arrayBuffer());
    if (shotsDir) {
      mkdirSync(resolve(repoRoot, shotsDir), { recursive: true });
      await Bun.write(resolve(repoRoot, shotsDir, `${row.name}.png`), png);
    }
    shots.push({ label: row.label, img: decodePng(png) });
  }
  const errors = sim("console").split("\n").filter((l) => /^error|render failed/.test(l));
  if (errors.length) console.error(errors.join("\n"));
  mkdirSync(dirname(out), { recursive: true });
  await Bun.write(out, encodePng(compose(shots)));
  console.log(`${out}: ${shots.length} states in ${((Date.now() - started) / 1000).toFixed(0)} s`);
} finally {
  sim("down");
  void server.stop(true);
}
