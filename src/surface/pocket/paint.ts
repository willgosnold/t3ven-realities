// Draws pocket's screen on a canvas the way the simulator draws the glasses: the same containers,
// lines wrapped where the G2 wraps them and each as wide as the G2 font makes it, green on black.
// Letter shapes come from a system font, so they look a little different; where lines break, what
// is cut and how lists scroll do not.
import type { Container, ListBox, TextBox } from "../../hud/page.ts";
import { textWidth, wrap } from "../../hud/text.ts";
import type { Profile } from "../profile.ts";
import { captureList, type Shown } from "./shown.ts";

/** Measured on simulator 0.9.5 screenshots: where a text line's baseline sits below its top, and a row's below the row's top. */
const LINE_BASELINE = 22;
const ROW_BASELINE = 28;
const ROW_LABEL_X = 12;
const BRIGHT = "#5cff5c";
const DIM = "#2e9a3a";
/** Text brightness, `textColor` 0..4. The simulator draws level 2 about half as bright as 4. */
const LEVELS = ["#173d1b", "#22602a", "#2e9a3a", "#45cc4a", BRIGHT];
const FONT = '400 20px Roboto, "Noto Sans", "DejaVu Sans", "Helvetica Neue", Arial, sans-serif';

export function createPainter(canvas: HTMLCanvasElement, profile: Profile) {
  const ctx = canvas.getContext("2d")!;
  const { w, h } = profile.screen;
  const widths = new Map<string, number>();
  let last: Shown | null = null;

  /**
   * A line in the system font. Each run of text between gaps of two or more spaces starts where the
   * G2 font puts it and is scaled to its G2 width, so a strip's aside sits at the right edge and
   * the padding never squeezes the words.
   */
  function line(text: string, x: number, y: number) {
    for (const run of text.matchAll(/\S+(?: \S+)*/g)) {
      const words = run[0];
      let width = widths.get(words);
      if (width === undefined) {
        if (widths.size > 5000) widths.clear();
        widths.set(words, (width = ctx.measureText(words).width));
      }
      ctx.save();
      ctx.translate(x + textWidth(text.slice(0, run.index)), y);
      if (width > 0) ctx.scale(textWidth(words) / width, 1);
      ctx.fillText(words, 0, 0);
      ctx.restore();
    }
  }

  function clip(c: Container, draw: () => void) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(c.x, c.y, c.w, c.h);
    ctx.clip();
    draw();
    ctx.restore();
  }

  function text(c: TextBox) {
    ctx.fillStyle = LEVELS[c.level] ?? BRIGHT;
    wrap(c.content, c.w - 2 * c.pad).forEach((l, i) => line(l, c.x + c.pad, c.y + c.pad + i * profile.text.lineH + LINE_BASELINE));
  }

  /** Rows the box shows, the highlight kept in view, centred when they do not fill it, as the firmware does. */
  function list(c: ListBox, selected: number | null) {
    const rowH = profile.list.rowH;
    const fits = Math.max(1, Math.floor(c.h / rowH));
    const first = selected === null ? 0 : Math.max(0, Math.min(selected - fits + 1, c.items.length - fits));
    const rows = c.items.slice(first, first + fits);
    const top = c.y + Math.max(0, (c.h - rows.length * rowH) / 2);
    rows.forEach((label, i) => {
      const y = top + i * rowH;
      const on = first + i === selected;
      if (on) {
        ctx.strokeStyle = BRIGHT;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(c.x + 1, y + 1, textWidth(label) + 2 * ROW_LABEL_X - 2, rowH - 2, 8);
        ctx.stroke();
      }
      ctx.fillStyle = on ? BRIGHT : DIM;
      line(label, c.x + ROW_LABEL_X, y + ROW_BASELINE);
    });
  }

  function draw(shown: Shown | null) {
    last = shown;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    ctx.font = FONT;
    ctx.textBaseline = "alphabetic";
    if (!shown) return;
    const capture = captureList(shown);
    for (const c of shown.boxes) clip(c, () => (c.kind === "text" ? text(c) : list(c, c === capture ? shown.selected : null)));
  }

  // A new font or a new pixel ratio changes glyph widths and the backing size.
  const redraw = () => {
    widths.clear();
    draw(last);
  };
  void document.fonts?.ready.then(redraw);
  window.addEventListener("resize", redraw);

  return { draw };
}
