// What a screen draws, and how it lands on the 576x288 glasses as containers. Pure: the
// surface in src/surface paints the containers.
import { G2 } from "../surface/profile.ts";
import type { Target } from "./state.ts";
import { asciiLine, asciiOnly, fit, lineCount, spread, truncateBytes } from "./text.ts";

/** One line on top. `aside` sits at the right edge. */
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

export interface Page {
  strip?: Strip;
  body: Body;
}

/** The target of the row at `index` on a page that was on the glasses. */
export function targetAt(page: Page, index: number): Target | null {
  return page.body.kind === "text" ? null : (page.body.items[index]?.target ?? null);
}

// ---------------------------------------------------------------- layout

// Device numbers come from the profile. The rest of this block is the HUD's own design.
const SCREEN_W = G2.screen.w;
export const SCREEN_H = G2.screen.h;
const MAX_ITEMS = G2.list.items;
const MAX_ITEM_BYTES = G2.list.itemBytes;
/** Bytes in a text container on create or rebuild. At 1000 the page is rejected and the bridge call never settles. */
export const MAX_TEXT_BYTES = G2.text.createBytes;
const STRIP_H = 36;
const INSET = 8;
const PAD = 4;
const ROW_H = G2.list.rowH;
const LINE_H = G2.text.lineH;
const MAX_CHOICE_ROWS = 4;
const STRIP_W = SCREEN_W - 2 * INSET;
const STRIP_SLACK = 6;
/** The text body under a strip: the width text wraps at, and the lines it shows without scrolling. */
export const BODY = { width: SCREEN_W - INSET - 2 * PAD, lines: Math.floor((SCREEN_H - STRIP_H - 2 * PAD) / LINE_H) };

interface Box {
  id: number;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  capture: boolean;
}
export type TextBox = Box & { kind: "text"; pad: number; content: string };
export type ListBox = Box & { kind: "list"; items: string[] };
export type Container = TextBox | ListBox;

const text = (id: number, name: string, y: number, h: number, content: string, opts: { capture?: boolean; w?: number } = {}): TextBox => ({
  kind: "text", id, name, x: INSET, y, w: opts.w ?? SCREEN_W - INSET, h, capture: opts.capture ?? false, pad: PAD,
  content: fit(asciiOnly(content), MAX_TEXT_BYTES),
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
  const out: Container[] = page.strip ? [text(1, "strip", 0, STRIP_H, stripLine(page.strip), { w: STRIP_W })] : [];
  const b = page.body;
  if (b.kind === "text") out.push(text(2, "body", top, SCREEN_H - top, b.text, { capture: true }));
  if (b.kind === "list") out.push(list(top, SCREEN_H - top, b.items));
  if (b.kind === "choice") {
    const detail = text(4, "detail", top, 0, b.detail);
    const h = Math.min(detailHeight(detail.content), detailRoom(top, b.items.length));
    out.push({ ...detail, h }, list(top + h, SCREEN_H - top - h, b.items));
  }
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
