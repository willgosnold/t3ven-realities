// What a screen draws, and how it lands on a device as containers, by the active profile. Pure:
// the surface in src/surface paints the containers.
import { G2, menusOf, type Menus, type Profile } from "../surface/profile.ts";
import type { Target } from "./state.ts";
import { byteLength, fit, fitWidth, fold, foldLine, lineCount, SPACE_WIDTH, spread, textWidth, truncateBytes, wrap } from "./text.ts";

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
 * Whether a tap on the row sends words to an agent, takes back its work or moves it: a reply, a
 * suggestion, a facts row, a phrase, T-3PO's Undo, or Move. The app never puts the cursor on such
 * a row by itself; a tap sends only what the operator moved the cursor onto.
 */
export const sends = (item: Item): boolean =>
  item.target?.kind === "quick" || item.target?.kind === "move" || (item.target?.kind === "card" && item.target.action === "undo");

/** The row a menu starts on, and lands on when the row under the cursor leaves: its first that does not send, else its first, as on Quick reply, which the operator opened to send. */
export const startRow = (items: readonly Item[]): number => Math.max(0, items.findIndex((i) => !sends(i)));

/** A menu's rows as a firmware list shows them: its start row first, since every rebuild puts the highlight on the first row. */
export function listOrder(items: Item[]): Item[] {
  const i = startRow(items);
  return i ? [items[i]!, ...items.slice(0, i), ...items.slice(i + 1)] : items;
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

// Device numbers and the hardware answers come from the active profile, passed in. The constants
// here are the HUD's own design.
const STRIP_H = 36;
const INSET = 8;
const PAD = 4;
const MAX_CHOICE_ROWS = 4;
const STRIP_SLACK = 6;
const HINT_H = 36;

/** Where text goes on a profile's screen: the numbers screens wrap and cut their text by. */
export interface Grid {
  /** The text body under a strip: the width text wraps at, the lines it shows, and the lines above a hint. */
  body: { width: number; lines: number; hinted: number };
  /** Bytes in a text container on create or rebuild. At 1000 on the G2 the page is rejected and the bridge call never settles. */
  maxText: number;
  /** Whether text keeps the glyphs beyond ASCII the font draws (`Hardware.glyphs`). */
  glyphs: boolean;
}

export function grid(profile: Profile): Grid {
  const linesIn = (h: number) => Math.floor((h - 2 * PAD) / profile.text.lineH);
  const { w, h } = profile.screen;
  return {
    body: { width: w - INSET - 2 * PAD, lines: linesIn(h - STRIP_H), hinted: linesIn(h - STRIP_H - HINT_H) },
    maxText: profile.text.createBytes,
    glyphs: profile.hardware.glyphs,
  };
}

/**
 * The look, in one place. Brightness is `textColor` 0..4. With the levels answer false the dim
 * bands draw at the content level, and the page still reads: the bands are placed, not coloured.
 */
const LOOK = { content: 4, meta: 2 } as const;

/**
 * The rule under the strip: dim underscores whose baseline falls on the strip's lower edge. Text,
 * not a border, so it goes dark with the body when the page empties, as rest needs.
 */
const RULE_Y = STRIP_H - 28;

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

/** Firmware centres rows that do not fill a list, so the box is sized to its rows. */
const listHeight = (profile: Profile, rows: number, room: number) => Math.min(Math.max(rows, 1) * profile.list.rowH + INSET, room);

const detailHeight = (profile: Profile, content: string) =>
  lineCount(content, profile.screen.w - INSET - 2 * PAD) * profile.text.lineH + 2 * PAD + INSET;
const detailRoom = (profile: Profile, top: number, rows: number) =>
  profile.screen.h - top - listHeight(profile, Math.min(rows, MAX_CHOICE_ROWS), profile.screen.h);

/**
 * Whether a question page with a strip shows all of `detail` above `rows` choices, uncut. Judged
 * as a list, whose rows are taller, so the answer holds however the profile paints menus.
 */
export function detailFits(profile: Profile, detail: string, rows: number): boolean {
  const content = fold(detail, profile.hardware.glyphs);
  return byteLength(content) <= profile.text.createBytes && detailHeight(profile, content) <= detailRoom(profile, STRIP_H, rows);
}

// ---------------------------------------------------------------- text menus

/** The cursor, and the indent of the rows it is not on: as wide as each other, so labels line up. */
const MARK = "> ";
const INDENT = " ".repeat(Math.round(textWidth(MARK) / SPACE_WIDTH));
const SLACK = 6;
/** What a list row shows before the firmware clips it, measured in the simulator, less some slack. */
const LIST_ROW_PX = 545;
/**
 * The px and bytes a menu row's label shows whole in, whichever way the profile paints menus.
 * Screens cut labels by it, so it is the G2's: every profile today shares its screen and font.
 */
export const ROW = { px: Math.min(LIST_ROW_PX, grid(G2).body.width - SLACK - textWidth(MARK)), bytes: G2.list.itemBytes };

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
function menuText(b: Extract<Body, { kind: "menu" }>, lines: number, g: Grid): string {
  const detail = b.detail ? wrap(fold(b.detail, g.glyphs), g.body.width - SLACK) : [];
  const n = Math.min(b.items.length, detail.length ? Math.max(MAX_CHOICE_ROWS, lines - detail.length - 1) : lines);
  const cursor = Math.max(0, Math.min(b.cursor ?? 0, b.items.length - 1));
  const first = Math.max(0, Math.min(cursor - n + 1, b.items.length - n));
  const rows = b.items.slice(first, first + n).map((item, i) => (first + i === cursor ? MARK : INDENT) + fitWidth(foldLine(item.label, g.glyphs), ROW.px));
  const head = detail.slice(0, Math.max(0, lines - n - (n ? 1 : 0)));
  return [...head, ...(head.length && n ? [""] : []), ...rows].join("\n");
}

/**
 * Containers for a page on the active profile, with menus painted as it says. Ids and names are
 * fixed per role so the diff can match them. A text menu has the same containers as a text page,
 * so moving between them, resting and waking are text updates in place.
 */
export function layout(page: Page, profile: Profile): Container[] {
  const menus = menusOf(profile);
  const { w: screenW, h: screenH } = profile.screen;
  const glyphs = profile.hardware.glyphs;
  const meta = profile.hardware.levels ? LOOK.meta : LOOK.content;
  const stripW = screenW - 2 * INSET;
  type TextOpts = { capture?: boolean; w?: number; level?: number };
  const text = (id: number, name: string, y: number, h: number, content: string, opts: TextOpts = {}): TextBox => ({
    kind: "text", id, name, x: INSET, y, w: opts.w ?? screenW - INSET, h, capture: opts.capture ?? false, pad: PAD,
    content: fit(fold(content, glyphs), profile.text.createBytes), level: opts.level ?? LOOK.content,
  });
  const list = (y: number, room: number, items: Item[]): ListBox => {
    const labels = items.slice(0, profile.list.items).map((i) => truncateBytes(i.label, profile.list.itemBytes, glyphs));
    return {
      kind: "list", id: 3, name: "list", x: 0, y, w: screenW, h: listHeight(profile, labels.length, room), capture: true,
      items: labels.length ? labels : [" "],
    };
  };
  const line = (s: string) => foldLine(s, glyphs);
  const lineW = stripW - 2 * PAD - STRIP_SLACK;
  const rule = "_".repeat(Math.floor(lineW / textWidth("_")));

  const top = page.strip ? STRIP_H : 0;
  const bottom = page.hint === undefined ? screenH : screenH - HINT_H;
  const out: Container[] = page.strip
    ? [
        // The strip as one line, the aside pushed right with spaces so either side updates in place.
        text(1, "strip", 0, STRIP_H, spread(line(page.strip.text), line(page.strip.aside ?? ""), lineW), { w: stripW, level: meta }),
        text(5, "rule", RULE_Y, STRIP_H, page.body.kind === "text" && !page.body.text ? "" : rule, { w: stripW, level: meta }),
      ]
    : [];
  const b = page.body;
  const room = bottom - top;
  const linesIn = (h: number) => Math.floor((h - 2 * PAD) / profile.text.lineH);
  if (b.kind === "text") out.push(text(2, "body", top, room, b.text, { capture: true }));
  else if (menus === "text") out.push(text(2, "body", top, room, menuText(b, linesIn(room), grid(profile)), { capture: true }));
  else if (b.detail === undefined) out.push(list(top, room, b.items));
  else {
    const detail = text(4, "detail", top, 0, b.detail);
    const h = Math.min(detailHeight(profile, detail.content), detailRoom(profile, top, b.items.length));
    out.push({ ...detail, h }, list(top + h, room - h, b.items));
  }
  if (page.hint !== undefined) out.push(text(7, "hint", bottom, HINT_H, line(page.hint), { w: stripW, level: meta }));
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

/**
 * How long a paint that only data asked for waits after the last paint. With slow text updates a
 * ticker or the words while speaking repaint once a second; with slow rebuilds a data change that
 * would rebuild the page (a menu's rows) is held back and coalesced.
 */
export const PACE = { fastMs: 300, slowMs: 1000, rebuildMs: 2000 } as const;

export function paceMs(prev: readonly Container[] | null, next: readonly Container[], profile: Profile): number {
  if (!profile.hardware.rebuild && patch(prev, next).kind === "rebuild") return PACE.rebuildMs;
  return profile.hardware.update ? PACE.fastMs : PACE.slowMs;
}

/**
 * How many ms from now the next page may paint, `sinceMs` after the last one. Input never waits,
 * whatever it rebuilds: a tap that opens a menu paints at once on the slowest hardware. Data waits
 * out its pace.
 */
export function paintWait(cause: "input" | "data", prev: readonly Container[] | null, next: readonly Container[], profile: Profile, sinceMs: number): number {
  return cause === "input" ? 0 : Math.max(0, paceMs(prev, next, profile) - sinceMs);
}
