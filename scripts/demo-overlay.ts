#!/usr/bin/env bun
// A demo clip: the real app's glasses, filmed in the simulator on the fake T3 (scripts/journeys/demo.ts),
// laid over a first-person video as the lens would show it. The display adds green light to
// the view: black is clear, lit pixels add, with a slight glow, held still while the view drifts.
//
//   bun scripts/demo-overlay.ts <clip> [--zoom fit|<n>] [--out <file>] [--no-captions] [--publish]   # capture, then composite
//   bun scripts/demo-overlay.ts capture                                                             # film the glasses only
//   bun scripts/demo-overlay.ts composite <clip> [same options]                                     # rerun on the last film
//
// Work and output go to ~/.local/share/t3ven/demo/ (mode 600: a clip of a home stays private).
// --zoom moves the camera closer, the display with it (docs/DEMO.md); fit, the default, draws it at
// its own 576x288. --publish makes the close-up, the true-width view (zoom 1) and an uncaptioned
// close-up, and copies them and the poster to ~/.local/share/t3ven/apk/demo/, served on the
// tailnet only. ffmpeg comes from $FFMPEG or PATH (docs/DEMO.md says how to get one).
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { drawText, GLYPH_H, textWidth, type Face } from "../src/labs/canvas/font.ts";
import { newFrame } from "../src/labs/canvas/frame.ts";
import { cut, posterAt, shot, type Zoom } from "./lib/demo.ts";
import type { Film } from "./lib/journey.ts";
import { repoRoot } from "./lib/tag.ts";

const WORK = join(homedir(), ".local/share/t3ven/demo");
const PUBLISH = join(homedir(), ".local/share/t3ven/apk/demo");
const FILM = join(WORK, "capture");
const FPS = 30;
/** The card arrives this long into the clip. */
const LEAD_S = 1;
/** The G2's green as sRGB channel gains: pure green, as the simulator paints it. Even publishes no hue. */
const GREEN = { r: 0, g: 1, b: 0 };
/** How much brighter a lit pixel is than the scene's white, before clipping: a 1200-nit panel against a room at night. */
const GAIN = 1.6;
const GLOW = { sigma: 3, amount: 0.5 };
/** The caption font at zoom 1; it grows with the zoom. */
const CAPTION_SCALE = 3;

const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const positional = args.filter((a, i) => !a.startsWith("--") && !["--out", "--zoom"].includes(args[i - 1] ?? ""));
const [first, second] = positional;
process.umask(0o077);
mkdirSync(WORK, { recursive: true, mode: 0o700 });

function ffmpeg(): string {
  const candidates = [process.env.FFMPEG, Bun.which("ffmpeg")].filter((x): x is string => Boolean(x));
  const found = candidates.find((c) => spawnSync(c, ["-hide_banner", "-encoders"], { encoding: "utf8" }).stdout?.includes("libx264"));
  if (found) return found;
  throw new Error(
    "no ffmpeg with libx264: set FFMPEG=/path/to/ffmpeg or put one on PATH. Without root:\n" +
      "  mkdir -p ~/.local/share/t3ven/tools/ffmpeg && cd ~/.local/share/t3ven/tools/ffmpeg\n" +
      "  bun add --ignore-scripts ffmpeg-static && node node_modules/ffmpeg-static/install.js\n" +
      "  export FFMPEG=~/.local/share/t3ven/tools/ffmpeg/node_modules/ffmpeg-static/ffmpeg",
  );
}

function run(cmd: string, argv: string[]) {
  const r = spawnSync(cmd, argv, { cwd: repoRoot, encoding: "utf8", maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(`${basename(cmd)} failed:\n${(r.stderr || r.stdout).split("\n").slice(-15).join("\n")}`);
  return r;
}

function capture() {
  const r = spawnSync("bun", [join(repoRoot, "scripts/verify.ts"), "run", "demo", "--out", FILM], { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  console.log(r.stdout.trim());
  if (r.status !== 0) throw new Error(`the demo journey failed; read ${FILM}/transcript.txt`);
}

/** The clip's shown size, length and rotation, from ffmpeg's own report. */
function probe(ff: string, clip: string) {
  const text = spawnSync(ff, ["-hide_banner", "-i", clip], { encoding: "utf8" }).stderr;
  const size = /Stream #\S+.*Video: .*?(\d{2,5})x(\d{2,5})/.exec(text);
  const duration = /Duration: (\d+):(\d+):([\d.]+)/.exec(text);
  if (!size || !duration) throw new Error(`ffmpeg cannot read a video in ${clip}`);
  const rotation = Number(/rotation of (-?[\d.]+)/.exec(text)?.[1] ?? 0);
  const [w, h] = [Number(size[1]), Number(size[2])];
  const turned = Math.abs(rotation) % 180 === 90;
  return { w: turned ? h : w, h: turned ? w : h, seconds: Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]), audio: /Audio: /.test(text) };
}

/** A caption as raw RGBA: white letters on a translucent dark box, readable on curtains and on shadow. */
function captionImage(text: string, zoom: number): { w: number; h: number; rgba: Uint8Array } {
  const scale = Math.round(CAPTION_SCALE * zoom);
  const CAPTION_FACE: Face = { scale, cellW: 6 * scale, lineH: 9 * scale };
  const pad = 4 * scale;
  const w = textWidth(text, CAPTION_FACE) + pad * 2;
  const h = GLYPH_H * CAPTION_FACE.scale + pad * 2;
  const ink = newFrame(w, h);
  drawText(ink, pad, pad, text, 15, CAPTION_FACE);
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) rgba.set(ink.px[i]! > 0 ? [255, 255, 255, 240] : [0, 0, 0, 110], i * 4);
  return { w, h, rgba };
}

function composite(ff: string, clip: string, out: string, opts: { captions: boolean; zoom: Zoom }) {
  const filmFile = join(FILM, "film.json");
  if (!existsSync(filmFile)) throw new Error(`no film at ${filmFile}; run: bun scripts/demo-overlay.ts capture`);
  const film = JSON.parse(readFileSync(filmFile, "utf8")) as Film;
  const view = probe(ff, clip);
  const seconds = Math.round(view.seconds * FPS) / FPS;
  const clipCut = cut(film, { anchor: "card", lead: LEAD_S, seconds, fps: FPS });
  const at = shot(view, opts.zoom);
  const { canvas } = at;

  const dir = join(WORK, "composite");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "hud"), { recursive: true });
  clipCut.frames.forEach((f, i) => copyFileSync(join(FILM, "film", f), join(dir, "hud", `${String(i).padStart(4, "0")}.png`)));

  // The scene moves closer by scaling up and cropping back; the canvas is drawn after, from the
  // filmed frames, at the size that keeps its angle to the room, so its text stays sharp.
  const closer = at.zoom === 1 ? "" : `,scale=${at.scaled.w}:${at.scaled.h}:flags=lanczos,crop=${at.crop.w}:${at.crop.h}:${at.crop.x}:${at.crop.y}`;
  const inputs = ["-i", clip, "-framerate", String(FPS), "-i", join(dir, "hud/%04d.png")];
  const graph = [
    // Each display pixel is a square emitter: averaging over the camera's pixel is its shape at this scale.
    `[1:v]format=rgba,alphaextract,scale=${canvas.w}:${canvas.h}:flags=area,format=gray,split[px][halo]`,
    `[halo]gblur=sigma=${(GLOW.sigma * at.zoom).toFixed(2)}[blur]`,
    `[px][blur]blend=all_expr='min(A+B*${GLOW.amount},255)',format=gbrp,colorchannelmixer=rr=${GREEN.r * GAIN}:gg=${GREEN.g * GAIN}:bb=${GREEN.b * GAIN}[hud]`,
    `color=c=black:s=${view.w}x${view.h}:r=${FPS},format=gbrp[dark]`,
    `[dark][hud]overlay=x=${canvas.x}:y=${canvas.y}:shortest=1:format=gbrp[light]`,
    `[0:v]scale=in_color_matrix=bt709:in_range=auto${closer},format=gbrp[scene]`,
    `[scene][light]blend=all_mode=addition:shortest=1[lit]`,
  ];
  let last = "lit";
  if (opts.captions) {
    clipCut.captions.forEach((c, i) => {
      const img = captionImage(c.text, at.zoom);
      const file = join(dir, `caption-${i}.rgba`);
      writeFileSync(file, img.rgba);
      inputs.push("-stream_loop", "-1", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${img.w}x${img.h}`, "-framerate", String(FPS), "-i", file);
      const y = view.h - img.h - Math.round(view.h * 0.06);
      graph.push(`[${last}][${i + 2}:v]overlay=x=(W-w)/2:y=${y}:enable='between(t,${c.from.toFixed(3)},${c.to.toFixed(3)})':shortest=0:eof_action=pass[c${i}]`);
      last = `c${i}`;
    });
  }
  graph.push(`[${last}]scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[v]`);

  run(ff, [
    "-v", "error", "-y", ...inputs,
    "-filter_complex", graph.join(";"),
    "-map", "[v]", ...(view.audio ? ["-map", "0:a:0", "-c:a", "copy"] : []),
    "-frames:v", String(Math.round(seconds * FPS)),
    "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-profile:v", "high", "-pix_fmt", "yuv420p",
    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
    "-movflags", "+faststart", out,
  ]);
  const poster = out.replace(/\.mp4$/, "") + "-poster.jpg";
  run(ff, ["-v", "error", "-y", "-ss", posterAt(clipCut, seconds).toFixed(3), "-i", out, "-frames:v", "1", "-q:v", "3", poster]);
  for (const f of [out, poster]) chmodSync(f, 0o600);
  console.log(`${out}: ${seconds.toFixed(2)} s, ${view.w}x${view.h}, zoom ${at.zoom.toFixed(3)}, canvas ${canvas.w}x${canvas.h} at ${canvas.x},${canvas.y}; card at ${LEAD_S} s; gestures ${clipCut.captions.map((c) => `${c.text} ${c.from.toFixed(1)} s`).join(", ")}${opts.captions ? "" : " (no captions)"}`);
  return { out, poster };
}

const zoomArg = option("zoom") ?? "fit";
const zoom: Zoom = zoomArg === "fit" ? "fit" : Number(zoomArg);
if (zoom !== "fit" && !(zoom >= 1)) throw new Error(`--zoom takes fit or a number of 1 or more, not ${zoomArg}`);
const captions = !args.includes("--no-captions");
if (first === "capture") capture();
else {
  const clip = first === "composite" ? second : first;
  if (!clip || !existsSync(clip)) throw new Error("usage: bun scripts/demo-overlay.ts <clip> | capture | composite <clip>  [--zoom fit|<n>] [--out <file>] [--no-captions] [--publish]");
  const ff = ffmpeg();
  if (first !== "composite") capture();
  const source = resolve(clip);
  if (!args.includes("--publish")) composite(ff, source, resolve(option("out") ?? join(WORK, "t3ven-demo.mp4")), { captions, zoom });
  else {
    // The close-up is the clip; the true-width view and an uncaptioned close-up go beside it.
    const made = composite(ff, source, join(WORK, "t3ven-demo.mp4"), { captions: true, zoom });
    composite(ff, source, join(WORK, "t3ven-demo-wide.mp4"), { captions: true, zoom: 1 });
    composite(ff, source, join(WORK, "t3ven-demo-clean.mp4"), { captions: false, zoom });
    mkdirSync(PUBLISH, { recursive: true });
    const files = [[made.out, "t3ven-demo.mp4"], [made.poster, "t3ven-demo-poster.jpg"], [join(WORK, "t3ven-demo-wide.mp4"), "t3ven-demo-wide.mp4"], [join(WORK, "t3ven-demo-clean.mp4"), "t3ven-demo-clean.mp4"]] as const;
    for (const [from, name] of files) {
      copyFileSync(from, join(PUBLISH, name));
      chmodSync(join(PUBLISH, name), 0o600);
      console.log(join(PUBLISH, name));
    }
  }
}
