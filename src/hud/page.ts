// What a screen draws, and how it lands on the 576x288 glasses as containers. Pure: the
// surface in src/surface paints the containers.
import { G2, menusOf, type Menus, type Profile } from "../surface/profile.ts";
import type { Target } from "./state.ts";
import { asciiLine, asciiOnly, fit, fitWidth, lineCount, SPACE_WIDTH, spread, textWidth, truncateBytes, wrap } from "./text.ts";

/** One dim line on top: where the operator is. `aside` sits at the right edge. */
export interface Strip {
  text: string;
  aside?: string;
}

/** A menu row. A tap on it carries `target` back in the `tap` message. */
export interface Item {
  label: string;
  target?: Target;
}

/**
 * A menu: rows, with `detail` above them when it has one (a question). The surface's profile
 * paints it as a list or as text. `cursor` is the row a text menu's cursor is on; the kernel sets
 * it, and a list ignores it, since the firmware moves a list's highlight itself.
 */
export type Body =
  | { kind: "menu"; items: Item[]; detail?: string; cursor?: number }
  | { kind: "text"; text: string };

/** `hint` is one dim line at the bottom that says what the gestures do. */
export interface Page {
  strip?: Strip;
  body: Body;
  hint?: string;
}

/**
 * The target of the row a tap chose on a page that was on the glasses, painted as `menus`: the
 * list's highlighted row `listIndex`, or the row under a text menu's cursor. Null off a menu, and
 * for a list when the tap did not come from the list.
 */
export function targetAt(page: Page, menus: Menus, listIndex: number | null): Target | null {
  const b = page.body;
  if (b.kind !== "menu") return null;
  const index = menus === "text" ? (b.cursor ?? 0) : listIndex;
  return index === null ? null : (b.items[index]?.target ?? null);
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
 * The look, in one place. Brightness is `textColor` 0..4, unverified on the glasses
 * (docs/ASSUMPTIONS.md): a page must read when every level looks the same.
 */
const LOOK = { content: 4, meta: 2 } as const;

/**
 * The rule under the strip: dim underscores whose baseline falls on the strip's lower edge. Text,
 * not a border, so it goes dark with the body when the page empties, as rest needs.
 */
const RULE_Y = STRIP_H - 28;
const RULE = "_".repeat(Math.floor((STRIP_W - 2 * PAD - STRIP_SLACK) / textWidth("_")));

interface Box {
  id: number;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  capture: boolean;
}
export type TextBox = Box & { kind: "text"; pad: number; content: string; level: number };
export type ListBox = Box & { kind: "list"; items: string[] };
export type Container = TextBox | ListBox;

type TextOpts = { capture?: boolean; w?: number; level?: number };
const text = (id: number, name: string, y: number, h: number, content: string, opts: TextOpts = {}): TextBox => ({
  kind: "text", id, name, x: INSET, y, w: opts.w ?? SCREEN_W - INSET, h, capture: opts.capture ?? false, pad: PAD,
  content: fit(asciiOnly(content), MAX_TEXT_BYTES), level: opts.level ?? LOOK.content,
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

/**
 * Whether a question page with a strip shows all of `detail` above `rows` choices, uncut. Judged
 * as a list, whose rows are taller, so the answer holds however the profile paints menus.
 */
export function detailFits(detail: string, rows: number): boolean {
  const content = asciiOnly(detail);
  return content.length <= MAX_TEXT_BYTES && detailHeight(content) <= detailRoom(STRIP_H, rows);
}

/** The strip as one line, the aside pushed right with spaces so either side updates in place. */
const stripLine = (strip: Strip): string =>
  spread(asciiLine(strip.text), asciiLine(strip.aside ?? ""), STRIP_W - 2 * PAD - STRIP_SLACK);

// ---------------------------------------------------------------- text menus

/** The cursor, and the indent of the rows it is not on: as wide as each other, so labels line up. */
const MARK = "> ";
const INDENT = " ".repeat(Math.round(textWidth(MARK) / SPACE_WIDTH));
const SLACK = 6;
/** What a list row shows before the firmware clips it, measured in the simulator, less some slack. */
const LIST_ROW_PX = 545;
/** The px and bytes a menu row's label shows whole in, whichever way the profile paints menus. */
export const ROW = { px: Math.min(LIST_ROW_PX, BODY.width - SLACK - textWidth(MARK)), bytes: MAX_ITEM_BYTES };

/** The longest prefix of `s` a menu row shows whole beside `beside`, ending in "..." when cut. */
export function fitRow(s: string, beside = ""): string {
  const px = ROW.px - textWidth(beside);
  const bytes = ROW.bytes - beside.length;
  if (textWidth(s) <= px && s.length <= bytes) return s;
  let out = s;
  while (out && (textWidth(out + "...") > px || out.length + 3 > bytes)) out = out.slice(0, -1);
  return out.trimEnd() + "...";
}

/**
 * A menu as `lines` lines of text: the detail on top, then as many rows as fit, each on one line,
 * the cursor's row marked. Rows past the room scroll to keep the cursor in view. It never takes
 * more lines than it has, since a body that overflows is scrolled by the firmware, not the app.
 */
function menuText(b: Extract<Body, { kind: "menu" }>, lines: number): string {
  const detail = b.detail ? wrap(asciiOnly(b.detail), BODY.width - SLACK) : [];
  const n = Math.min(b.items.length, detail.length ? Math.max(MAX_CHOICE_ROWS, lines - detail.length - 1) : lines);
  const cursor = Math.max(0, Math.min(b.cursor ?? 0, b.items.length - 1));
  const first = Math.max(0, Math.min(cursor - n + 1, b.items.length - n));
  const rows = b.items.slice(first, first + n).map((item, i) => (first + i === cursor ? MARK : INDENT) + fitWidth(asciiLine(item.label), ROW.px));
  const head = detail.slice(0, Math.max(0, lines - n - (n ? 1 : 0)));
  return [...head, ...(head.length && n ? [""] : []), ...rows].join("\n");
}

/**
 * Containers for a page, with menus painted as the profile says. Ids and names are fixed per role
 * so the diff can match them. A text menu has the same containers as a text page, so moving
 * between them, resting and waking are text updates in place.
 */
export function layout(page: Page, profile: Profile): Container[] {
  const menus = menusOf(profile);
  const top = page.strip ? STRIP_H : 0;
  const bottom = page.hint === undefined ? SCREEN_H : SCREEN_H - HINT_H;
  const out: Container[] = page.strip
    ? [
        text(1, "strip", 0, STRIP_H, stripLine(page.strip), { w: STRIP_W, level: LOOK.meta }),
        text(5, "rule", RULE_Y, STRIP_H, page.body.kind === "text" && !page.body.text ? "" : RULE, { w: STRIP_W, level: LOOK.meta }),
      ]
    : [];
  const b = page.body;
  const room = bottom - top;
  if (b.kind === "text") out.push(text(2, "body", top, room, b.text, { capture: true }));
  else if (menus === "text") out.push(text(2, "body", top, room, menuText(b, linesIn(room)), { capture: true }));
  else if (b.detail === undefined) out.push(list(top, room, b.items));
  else {
    const detail = text(4, "detail", top, 0, b.detail);
    const h = Math.min(detailHeight(detail.content), detailRoom(top, b.items.length));
    out.push({ ...detail, h }, list(top + h, room - h, b.items));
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
