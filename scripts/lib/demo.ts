// The pure half of scripts/demo-overlay.ts: which filmed frame shows at each frame of the clip,
// when each input's caption shows, and where on the camera's view the glasses' canvas lands.
import { G2 } from "../../src/surface/profile.ts";
import type { Film, Input } from "./journey.ts";

/** One frame of the clip and what goes on it. */
export interface Cut {
  /** Ms into the film where the clip starts. */
  startMs: number;
  /** The film's frame file for each frame of the clip, in order. */
  frames: string[];
  /** Each input's caption, in seconds into the clip. */
  captions: { text: string; from: number; to: number }[];
}

const CAPTION: Record<Input, string> = { click: "tap", double_click: "double tap", up: "swipe", down: "swipe", long_press: "hold", long_press_release: "release" };

/**
 * The clip of `seconds` at `fps` that starts `lead` s before the film's mark `anchor`. Each clip
 * frame shows the last filmed frame taken at or before its time, as the glasses would. Throws when
 * the film does not cover the clip or a gesture falls outside it: a story that does not fit.
 */
export function cut(film: Film, opts: { anchor: string; lead: number; seconds: number; fps: number; captionSeconds?: number }): Cut {
  const mark = film.marks.find((m) => m.name === opts.anchor);
  if (!mark) throw new Error(`the film has no mark "${opts.anchor}"; it has ${film.marks.map((m) => m.name).join(", ") || "none"}`);
  const startMs = mark.ms - opts.lead * 1000;
  const endMs = startMs + opts.seconds * 1000;
  const first = film.frames[0];
  if (!first || first.ms > startMs) throw new Error(`the film starts ${((first?.ms ?? 0) - startMs).toFixed(0)} ms too late for a ${opts.lead} s lead`);
  if (film.ms < endMs) throw new Error(`the film ends ${(endMs - film.ms).toFixed(0)} ms before the clip does`);
  const outside = film.gestures.filter((g) => g.ms > mark.ms && (g.ms < startMs || g.ms >= endMs));
  if (outside.length) throw new Error(`gestures fall after the clip: ${outside.map((g) => `${CAPTION[g.action]} at ${((g.ms - startMs) / 1000).toFixed(2)} s`).join(", ")}`);

  const frames: string[] = [];
  let at = 0;
  for (let k = 0; k < Math.round(opts.seconds * opts.fps); k++) {
    const t = startMs + (k * 1000) / opts.fps;
    while (at + 1 < film.frames.length && film.frames[at + 1]!.ms <= t) at++;
    frames.push(film.frames[at]!.file);
  }
  const shown = film.gestures.filter((g) => g.ms >= startMs && g.ms < endMs).map((g) => ({ text: CAPTION[g.action], from: (g.ms - startMs) / 1000 }));
  const captions = shown.map((c, i) => ({ ...c, to: Math.min(c.from + (opts.captionSeconds ?? 0.8), shown[i + 1]?.from ?? Infinity, opts.seconds) }));
  return { startMs, frames, captions };
}

/**
 * The optics the overlay assumes, each with its source. Angles are diagonal fields of view.
 * The display: Even's G2 spec, 27.5 deg across a 640x350 panel, of which apps draw 576x288
 * (vrarwiki.com/wiki/Even_Realities_G2; nervegna.substack.com's G2 developer review).
 * The camera: the clip's metadata names a Pixel 8 Pro, whose main camera Google rates at 82 deg
 * (gsmarena.com's Pixel 8 Pro review). Stabilisation crop is ignored, which makes the canvas a
 * little small if the phone cropped. Elevation is a guess: reviewers put the text "in the upper
 * part of your vision", so the canvas's centre sits 7 deg above the camera's axis, its bottom
 * edge just above it. Transmission is 98% (Even's spec), so the scene is not dimmed anywhere.
 */
export const OPTICS = {
  cameraDiagDeg: 82,
  displayDiagDeg: 27.5,
  panel: { w: 640, h: 350 },
  canvas: G2.screen,
  elevationDeg: 7,
};

export type Optics = typeof OPTICS;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The canvas's px per display px on a `view`, and its centre, with both treated as pinhole projections. */
function project(view: { w: number; h: number }, optics: Optics) {
  const focal = (diagPx: number, diagDeg: number) => diagPx / 2 / Math.tan((diagDeg * Math.PI) / 360);
  const camera = focal(Math.hypot(view.w, view.h), optics.cameraDiagDeg);
  const display = focal(Math.hypot(optics.panel.w, optics.panel.h), optics.displayDiagDeg);
  return { scale: camera / display, cx: view.w / 2, cy: view.h / 2 - camera * Math.tan((optics.elevationDeg * Math.PI) / 180) };
}

/** Where the canvas lands on a `view`-sized frame at true size, in px. */
export function place(view: { w: number; h: number }, optics: Optics = OPTICS): Rect & { scale: number } {
  const { canvas } = shot(view, 1, optics);
  return { ...canvas, scale: project(view, optics).scale };
}

/** `fit`: the zoom that draws the canvas one camera px per display px, as sharp as it gets. */
export type Zoom = number | "fit";

/**
 * The view `zoom` times closer: the scene scaled up by `zoom` to `scaled`, then cropped back to
 * the view's size at `crop`, and the canvas drawn on that at the same angle to the room. The crop
 * keeps the canvas where it sits at zoom 1, as far as the scene's edges allow, so no bars show.
 */
export function shot(view: { w: number; h: number }, zoom: Zoom, optics: Optics = OPTICS): { zoom: number; scaled: { w: number; h: number }; crop: Rect; canvas: Rect } {
  const { scale, cx, cy } = project(view, optics);
  const want = zoom === "fit" ? 1 / scale : zoom;
  if (!(want >= 1)) throw new Error(`zoom ${zoom} is under 1: the scene would not fill the frame`);
  const scaled = { w: Math.round(view.w * want), h: Math.round(view.h * want) };
  const [zx, zy] = [scaled.w / view.w, scaled.h / view.h];
  const clamp = (v: number, max: number) => Math.round(Math.min(Math.max(v, 0), max));
  const crop = { x: clamp(cx * zx - cx, scaled.w - view.w), y: clamp(cy * zy - cy, scaled.h - view.h), w: view.w, h: view.h };
  const w = Math.round(optics.canvas.w * scale * zx);
  const h = Math.round(optics.canvas.h * scale * zy);
  return { zoom: zx, scaled, crop, canvas: { x: Math.round(cx * zx - crop.x - w / 2), y: Math.round(cy * zy - crop.y - h / 2), w, h } };
}

/** The moment the poster shows: the cursor settled on the suggestion, after the swipe's scroll; else the middle. */
export function posterAt(c: Cut, seconds: number): number {
  const swipe = c.captions.find((x) => x.text === "swipe");
  return swipe ? Math.min(swipe.from + 0.5, swipe.to - 0.05) : seconds / 2;
}
