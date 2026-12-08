// The pure half of scripts/demo-overlay.ts: which filmed frame shows at each frame of the clip,
// when each input's caption shows, and where on the camera's view the glasses' canvas lands.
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
  canvas: { w: 576, h: 288 },
  elevationDeg: 7,
};

export type Optics = typeof OPTICS;

/** Where the canvas lands on a `frame`-sized view, in px, with both treated as pinhole projections. */
export function place(frame: { w: number; h: number }, optics: Optics = OPTICS): { x: number; y: number; w: number; h: number; scale: number } {
  const focal = (diagPx: number, diagDeg: number) => diagPx / 2 / Math.tan((diagDeg * Math.PI) / 360);
  const camera = focal(Math.hypot(frame.w, frame.h), optics.cameraDiagDeg);
  const display = focal(Math.hypot(optics.panel.w, optics.panel.h), optics.displayDiagDeg);
  const scale = camera / display;
  const w = Math.round(optics.canvas.w * scale);
  const h = Math.round(optics.canvas.h * scale);
  const cy = frame.h / 2 - camera * Math.tan((optics.elevationDeg * Math.PI) / 180);
  return { x: Math.round(frame.w / 2 - w / 2), y: Math.round(cy - h / 2), w, h, scale };
}
