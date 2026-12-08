// What a screen draws, and how it lands on the 576x288 glasses as containers. Pure: the
// renderer in src/app turns containers into SDK calls.
import type { Target } from "./state.ts";
import { asciiLine, asciiOnly, fit, lineCount, spread, truncateBytes } from "./text.ts";

/** One dim line on top: where the operator is. `aside` sits at the right edge. */
export interface Strip {
  text: string;
  aside?: string;
}

/** A list row. A tap on it carries `target` back in the `tap` message. */
export interface Item {
  label: string;
  target?: Target;
}

export type Body =
  | { kind: "list"; items: Item[] }
  | { kind: "text"; text: string }
  | { kind: "choice"; detail: string; items: Item[] };

/** `hint` is one dim line at the bottom that says what the gestures do. */
export interface Page {
  strip?: Strip;
  body: Body;
  hint?: string;
}

/** The target of the row at `index` on a page that was on the glasses. */
export function targetAt(page: Page, index: number): Target | null {
  return page.body.kind === "text" ? null : (page.body.items[index]?.target ?? null);
}

// ---------------------------------------------------------------- layout

const SCREEN_W = 576;
export const SCREEN_H = 288;
const MAX_ITEMS = 20;
const MAX_ITEM_BYTES = 63;
/** Bytes in a text container on create or rebuild. At 1000 the page is rejected and the bridge call never settles. */
export const MAX_TEXT_BYTES = 999;
const STRIP_H = 36;
const INSET = 8;
const PAD = 4;
const ROW_H = 40;
const LINE_H = 27;
const MAX_CHOICE_ROWS = 4;
const STRIP_W = SCREEN_W - 2 * INSET;
const STRIP_SLACK = 6;
const HINT_H = 36;
const linesIn = (h: number) => Math.floor((h - 2 * PAD) / LINE_H);
/**
 * The text body under a strip: the width text wraps at, the lines it shows without scrolling, and
 * the lines it shows above a hint.
 */
export const BODY = {
  width: SCREEN_W - INSET - 2 * PAD,
  lines: linesIn(SCREEN_H - STRIP_H),
  hinted: linesIn(SCREEN_H - STRIP_H - HINT_H),
};

/**
 * The look, in one place. Brightness is `textColor` 0..4 and border colour 0..15. Both are
 * unverified on the glasses (docs/ASSUMPTIONS.md): a page must read when every level looks the
 * same and no rule draws.
 */
const LOOK = { content: 4, meta: 2, rule: { borderWidth: 1, borderColor: 5, borderRadius: 0 } } as const;

interface Box {
  id: number;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  capture: boolean;
}
type Border = { borderWidth: number; borderColor: number; borderRadius: number };
export type TextBox = Box & { kind: "text"; pad: number; content: string; level: number; border?: Border };
export type ListBox = Box & { kind: "list"; items: string[] };
export type Container = TextBox | ListBox;

type TextOpts = { capture?: boolean; w?: number; level?: number; border?: Border };
const text = (id: number, name: string, y: number, h: number, content: string, opts: TextOpts = {}): TextBox => ({
  kind: "text", id, name, x: INSET, y, w: opts.w ?? SCREEN_W - INSET, h, capture: opts.capture ?? false, pad: PAD,
  content: fit(asciiOnly(content), MAX_TEXT_BYTES), level: opts.level ?? LOOK.content, ...(opts.border && { border: opts.border }),
});

/** Firmware centres rows that do not fill a list, so the box is sized to its rows. */
const listHeight = (rows: number, room: number) => Math.min(Math.max(rows, 1) * ROW_H + INSET, room);

const list = (y: number, room: number, items: Item[]): ListBox => {
  const labels = items.slice(0, MAX_ITEMS).map((i) => truncateBytes(i.label, MAX_ITEM_BYTES));
  return {
    kind: "list", id: 3, name: "list", x: 0, y, w: SCREEN_W, h: listHeight(labels.length, room), capture: true,
    items: labels.length ? labels : [" "],
  };
};

const detailHeight = (content: string) => lineCount(content, SCREEN_W - INSET - 2 * PAD) * LINE_H + 2 * PAD + INSET;
const detailRoom = (top: number, rows: number) => SCREEN_H - top - listHeight(Math.min(rows, MAX_CHOICE_ROWS), SCREEN_H);

/** Whether a choice page with a strip shows all of `detail` above `rows` choices, uncut. */
export function detailFits(detail: string, rows: number): boolean {
  const content = asciiOnly(detail);
  return content.length <= MAX_TEXT_BYTES && detailHeight(content) <= detailRoom(STRIP_H, rows);
}

/** The strip as one line, the aside pushed right with spaces so either side updates in place. */
const stripLine = (strip: Strip): string =>
  spread(asciiLine(strip.text), asciiLine(strip.aside ?? ""), STRIP_W - 2 * PAD - STRIP_SLACK);

/** Containers for a page. Ids and names are fixed per role so the diff can match them. */
export function layout(page: Page): Container[] {
  const top = page.strip ? STRIP_H : 0;
  const bottom = page.hint === undefined ? SCREEN_H : SCREEN_H - HINT_H;
  const out: Container[] = page.strip
    ? [
        text(1, "strip", 0, STRIP_H, stripLine(page.strip), { w: STRIP_W, level: LOOK.meta }),
        // The rule spans the strip's text, not the container: from its left edge to its aside's right edge.
        { ...text(5, "rule", STRIP_H, 1, "", { w: STRIP_W - 2 * PAD - STRIP_SLACK + 2, border: LOOK.rule }), x: INSET + PAD },
      ]
    : [];
  const b = page.body;
  if (b.kind === "text") out.push(text(2, "body", top, bottom - top, b.text, { capture: true }));
  if (b.kind === "list") out.push(list(top, bottom - top, b.items));
  if (b.kind === "choice") {
    const detail = text(4, "detail", top, 0, b.detail);
    const h = Math.min(detailHeight(detail.content), detailRoom(top, b.items.length));
    out.push({ ...detail, h }, list(top + h, bottom - top - h, b.items));
  }
  if (page.hint !== undefined) out.push(text(7, "hint", bottom, HINT_H, asciiLine(page.hint), { w: STRIP_W, level: LOOK.meta }));
  return out;
}

export type Patch =
  | { kind: "none" }
  | { kind: "rebuild" }
  | { kind: "upgrade"; texts: TextBox[] };

/** The cheapest way from what is on the glasses to the next layout. */
export function patch(prev: readonly Container[] | null, next: readonly Container[]): Patch {
  const shape = (c: Container) => JSON.stringify(c.kind === "text" ? { ...c, content: null } : c);
  if (!prev || prev.length !== next.length || prev.some((c, i) => shape(c) !== shape(next[i]!))) return { kind: "rebuild" };
  const texts = next.filter((c, i): c is TextBox => c.kind === "text" && c.content !== (prev[i] as TextBox).content);
  return texts.length ? { kind: "upgrade", texts } : { kind: "none" };
}
