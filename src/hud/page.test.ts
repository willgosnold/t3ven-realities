import { describe, expect, test } from "bun:test";
import { G2, withHardware, withMenus } from "../surface/profile.ts";
import { fitRow, grid, layout, PACE, paceMs, paintWait, patch, ROW, targetAt, type Container, type Item, type Page, type TextBox } from "./page.ts";
import { textWidth, wrap } from "./text.ts";

const SCREEN_H = G2.screen.h;
const LEVELS = withHardware(G2, { ...G2.hardware, levels: true });
const LISTS = withMenus(G2, "list");
const BODY = grid(G2).body;

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `row ${i}` }));
const byName = (cs: Container[], name: string) => cs.find((c) => c.name === name)!;

describe("layout", () => {
  test("a strip takes the top line and the list hugs it, sized to its rows until they overflow", () => {
    const home = (n: number) => layout({ strip: { text: "!1 ?0 >2", aside: "live" }, body: { kind: "menu", items: rows(n) } }, LISTS);
    const strip = byName(home(3), "strip");
    const short = byName(home(3), "list");
    const full = byName(home(20), "list");
    expect(strip.y).toBe(0);
    expect(short.y).toBe(strip.h);
    expect(byName(home(4), "list").h).toBeGreaterThan(short.h);
    expect(short.y + short.h).toBeLessThan(SCREEN_H);
    expect(full.y + full.h).toBe(SCREEN_H);
    expect(home(3).filter((c) => c.capture)).toEqual([short]);
  });

  test("without a strip the body starts at the top", () => {
    const [body] = layout({ body: { kind: "text", text: "hi" } }, LISTS);
    expect(body).toMatchObject({ kind: "text", y: 0, h: SCREEN_H, capture: true });
  });

  test("choices follow the detail, which grows with its text until the choices would not fit", () => {
    const page = (detail: string, n = 2): Container[] =>
      layout({ strip: { text: "s" }, body: { kind: "menu", detail, items: rows(n) } }, LISTS);
    for (const cs of [page("Squash or keep?"), page("word ".repeat(60)), page("word ".repeat(400), 9)]) {
      const detail = byName(cs, "detail");
      const list = byName(cs, "list");
      expect(detail.y).toBe(byName(cs, "strip").h);
      expect(list.y).toBe(detail.y + detail.h);
      expect(list.y + list.h).toBeLessThanOrEqual(SCREEN_H);
      expect(list.capture && !detail.capture).toBe(true);
    }
    expect(byName(page("word ".repeat(60)), "detail").h).toBeGreaterThan(byName(page("Squash or keep?"), "detail").h);
    expect(byName(page("word ".repeat(400), 9), "list").h).toBe(byName(page("x", 4), "list").h);
  });

  test("fits the hardware limits: 20 rows of 63 ASCII bytes, 999 bytes of text", () => {
    const long = { label: "café — " + "x".repeat(200) };
    const list = layout({ body: { kind: "menu", items: [long, ...rows(30)] } }, LISTS)[0]!;
    if (list.kind !== "list") throw new Error("expected a list");
    expect(list.items).toHaveLength(20);
    expect(list.items[0]).toStartWith("cafe - xxx");
    expect(list.items.every((s) => /^[\x20-\x7e]{1,63}$/.test(s))).toBe(true);

    const text = layout({ body: { kind: "text", text: "“q” " + "y".repeat(5000) } }, LISTS)[0]!;
    expect(text.kind === "text" && new TextEncoder().encode(text.content).length).toBe(999);
    expect(text.kind === "text" && text.content).toStartWith('"q" yyy');
  });

  test("an empty list still has one row, since the firmware needs one", () => {
    const list = layout({ body: { kind: "menu", items: [] } }, LISTS)[0]!;
    expect(list.kind === "list" && list.items.length).toBe(1);
  });

  test("the strip keeps the aside at the right edge and cuts long text to one line", () => {
    const line = (text: string, aside?: string) => {
      const c = byName(layout({ strip: { text, aside }, body: { kind: "text", text: "" } }, G2), "strip");
      return c.kind === "text" ? c.content : "";
    };
    const live = line("!1 ?0 >2", "live");
    const connecting = line("!1 ?0 >2", "connecting");
    expect(live).toMatch(/^!1 \?0 >2 {2,}live$/);
    expect(connecting).toMatch(/^!1 \?0 >2 {2,}connecting$/);
    expect(Math.abs(textWidth(live) - textWidth(connecting))).toBeLessThanOrEqual(5);

    const long = line("t3ven demo: " + "a very long thread title ".repeat(6), "running");
    expect(long).toMatch(/\.\.\. {2,}running$/);
    expect(textWidth(long)).toBeLessThanOrEqual(textWidth(live) + 5);
    expect(line("just text")).toBe("just text");
  });
});

describe("look", () => {
  const texts = (page: Page) => layout(page, G2).flatMap((c) => (c.kind === "text" ? [c] : []));

  test("with brightness steps the strip and the hint are dimmer than the body, and a hint takes the bottom line from it", () => {
    const page = (hint?: string): Page => ({ strip: { text: "web: a" }, body: { kind: "text", text: "words" }, ...(hint !== undefined && { hint }) });
    const [strip, rule, body, hint] = ["strip", "rule", "body", "hint"].map((n) => byName(layout(page("Tap sends."), LEVELS), n)) as TextBox[];
    expect(strip!.level).toBeLessThan(body!.level);
    expect(hint!.level).toBe(strip!.level);
    expect(rule!.content.trim()).not.toBe("");
    expect(hint).toMatchObject({ y: body!.y + body!.h, content: "Tap sends." });
    expect(hint!.y + hint!.h).toBe(SCREEN_H);
    expect(byName(layout(page(), G2), "body").h).toBeGreaterThan(body!.h);
  });

  test("a page with an empty strip and body lights nothing, and lights again as a text update", () => {
    const dark: Page = { strip: { text: "" }, body: { kind: "text", text: "" } };
    const lit: Page = { strip: { text: "1/2" }, body: { kind: "text", text: "a card" } };
    expect(texts(dark).every((c) => !c.content.trim())).toBe(true);
    expect(patch(layout(dark, G2), layout(lit, G2)).kind).toBe("upgrade");
  });
});

describe("patch", () => {
  const home = (strip: string, labels: string[]): Container[] =>
    layout({ strip: { text: strip, aside: "live" }, body: { kind: "menu", items: labels.map((label) => ({ label })) } }, LISTS);

  test("nothing to send when the layout is the same", () => {
    expect(patch(home("!1", ["a"]), home("!1", ["a"]))).toEqual({ kind: "none" });
  });

  test("text changes upgrade in place, only the containers that changed", () => {
    const p = patch(home("!1", ["a"]), home("!2", ["a"]));
    expect(p.kind === "upgrade" && p.texts.map((c) => c.name)).toEqual(["strip"]);
  });

  test("a list change, a new structure, or a first paint rebuilds", () => {
    expect(patch(home("!1", ["a"]), home("!1", ["b"])).kind).toBe("rebuild");
    expect(patch(home("!1", ["a"]), layout({ strip: { text: "!1" }, body: { kind: "text", text: "a" } }, LISTS)).kind).toBe("rebuild");
    expect(patch(null, home("!1", ["a"])).kind).toBe("rebuild");
  });
});

describe("hardware answers", () => {
  const page: Page = { strip: { text: "web: café", aside: "+" }, body: { kind: "text", text: "“Ship it” – naïve résumé …" }, hint: "Tap sends." };
  const with_ = (h: Partial<typeof G2.hardware>) => withHardware(G2, { ...G2.hardware, ...h });
  const levels = (cs: Container[]) => cs.flatMap((c) => (c.kind === "text" ? [c.level] : []));

  test("with no brightness steps every line is drawn at one level", () => {
    expect(new Set(levels(layout(page, with_({ levels: false }))))).toEqual(new Set([4]));
    expect(new Set(levels(layout(page, with_({ levels: true }))))).toEqual(new Set([2, 4]));
  });

  test("text folds to ASCII unless the font draws accents and curly quotes, and stays in the byte cap either way", () => {
    const body = (h: Partial<typeof G2.hardware>) => (byName(layout(page, with_(h)), "body") as TextBox).content;
    expect(body({ glyphs: false })).toBe('"Ship it" - naive resume ...');
    expect(body({ glyphs: true })).toBe("“Ship it” – naïve résumé …");
    const long = layout({ body: { kind: "text", text: "é".repeat(2000) } }, with_({ glyphs: true }))[0] as TextBox;
    expect(new TextEncoder().encode(long.content).length).toBeLessThanOrEqual(G2.text.createBytes);
    const row = layout({ body: { kind: "menu", items: [{ label: "é".repeat(100) }] } }, with_({ glyphs: true, rebuild: true }))[0]!;
    expect(row.kind === "list" && new TextEncoder().encode(row.items[0]!).length).toBeLessThanOrEqual(G2.list.itemBytes);
  });

  test("a data paint waits longer when text updates are slow, and a rebuild waits longest when rebuilds are slow", () => {
    const text = (t: string): Page => ({ strip: { text: "s" }, body: { kind: "text", text: t } });
    const list: Page = { strip: { text: "s" }, body: { kind: "text", text: "a" }, hint: "Tap sends." };
    const pace = (from: Page, to: Page, h: Partial<typeof G2.hardware>) => paceMs(layout(from, with_(h)), layout(to, with_(h)), with_(h));
    expect(pace(text("a"), text("b"), { update: true })).toBe(PACE.fastMs);
    expect(pace(text("a"), text("b"), { update: false })).toBe(PACE.slowMs);
    expect(pace(text("a"), list, { rebuild: true, update: true })).toBe(PACE.fastMs);
    expect(pace(text("a"), list, { rebuild: false, update: true })).toBe(PACE.rebuildMs);
  });
});

test("a tap that rebuilds the page paints at once on the slowest hardware, while data that would rebuild waits", () => {
  const slow = withHardware(G2, { ...G2.hardware, rebuild: false, update: false });
  const card = layout({ strip: { text: "1/2 done" }, body: { kind: "text", text: "Redirect loop fixed." } }, slow);
  // A menu on the G2 is a text page, so no rebuild; the voice page adds its hint, which is one.
  const menu = layout({ strip: { text: "steer -> api: oauth" }, body: { kind: "text", text: "Listening..." }, hint: "Tap when done." }, slow);
  expect(patch(card, menu).kind).toBe("rebuild");
  expect(paintWait("input", card, menu, slow, 0)).toBe(0);
  expect(paintWait("data", card, menu, slow, 0)).toBe(PACE.rebuildMs);
  expect(paintWait("data", card, menu, slow, 1500)).toBe(PACE.rebuildMs - 1500);
});
describe("menus as text", () => {
  const menu = (items: Item[], cursor = 0, detail?: string): Page => ({ strip: { text: "web: a" }, body: { kind: "menu", items, cursor, ...(detail && { detail }) } });
  const body = (page: Page) => (byName(layout(page, G2), "body") as TextBox).content;
  const targets = (n: number): Item[] => Array.from({ length: n }, (_, i) => ({ label: `row ${i}`, target: { kind: "thread", threadId: `t${i}` } }));

  test("rows are lines in the body, the cursor's marked and the rest indented to line up", () => {
    expect(body(menu(rows(3), 1)).split("\n")).toEqual(["   row 0", "> row 1", "   row 2"]);
    const [box] = layout(menu(rows(3)), G2).filter((c) => c.capture);
    expect(box).toMatchObject({ kind: "text", name: "body" });
  });

  test("a menu never overflows its body: rows scroll to keep the cursor in view, and each stays on one line", () => {
    const long = { label: "a very long row label that would wrap onto a second line ".repeat(3) };
    for (const n of [0, 1, 4, 9, 10, 20])
      for (const detail of [undefined, "Squash or keep?", "word ".repeat(80)])
        for (let cursor = 0; cursor < Math.max(n, 1); cursor++) {
          const text = body(menu([long, ...rows(n)].slice(0, n), cursor, detail));
          const lines = text.split("\n");
          expect(wrap(text, BODY.width).length).toBe(lines.length);
          expect(lines.length).toBeLessThanOrEqual(BODY.lines);
          if (n) expect(lines.filter((l) => l.startsWith("> "))).toHaveLength(1);
        }
    expect(body(menu(rows(20), 15)).split("\n").at(-1)).toBe("> row 15");
  });

  test("a question's detail sits above its rows, a blank line between, and gives way to them", () => {
    expect(body(menu(rows(2), 0, "Squash or keep?"))).toBe("Squash or keep?\n\n> row 0\n   row 1");
    const cut = body(menu(rows(4), 0, "word ".repeat(200))).split("\n");
    expect(cut.slice(-5)).toEqual(["", "> row 0", "   row 1", "   row 2", "   row 3"]);
  });

  test("opening, moving and closing a menu over a text page are text updates; as a list each one rebuilds", () => {
    const card: Page = { strip: { text: "1/2  done 4m ago" }, body: { kind: "text", text: "+ web: a\n\nDone." } };
    const swap = (a: Page, b: Page, menus: "list" | "text") => patch(layout(a, withMenus(G2, menus)), layout(b, withMenus(G2, menus))).kind;
    expect([swap(card, menu(rows(4)), "text"), swap(menu(rows(4)), menu(rows(4), 2), "text"), swap(menu(rows(4), 2), card, "text")]).toEqual(["upgrade", "upgrade", "upgrade"]);
    expect([swap(card, menu(rows(4)), "list"), swap(menu(rows(4)), menu(rows(3)), "list"), swap(menu(rows(4)), card, "list")]).toEqual(["rebuild", "rebuild", "rebuild"]);
  });

  test("a tap chooses the same row either way: the list's highlight, or the text menu's cursor", () => {
    const page = menu(targets(4), 2);
    expect(targetAt(page, "list", 2)).toEqual({ kind: "thread", threadId: "t2" });
    expect(targetAt(page, "text", null)).toEqual({ kind: "thread", threadId: "t2" });
    expect(targetAt(page, "list", null)).toBeNull();
    expect(targetAt({ body: { kind: "text", text: "a" } }, "text", null)).toBeNull();
  });

  test("a row label fits a list row and a text line alike, cut with ... when it would not", () => {
    const long = "a long suggestion that goes on well past the width of one row on the glasses";
    expect(fitRow("Commit it")).toBe("Commit it");
    expect(fitRow(long)).toEndWith("...");
    expect(textWidth(fitRow(long, 'Send ""'))).toBeLessThanOrEqual(ROW.px - textWidth('Send ""'));
    expect(fitRow("x".repeat(100)).length).toBeLessThanOrEqual(ROW.bytes);
  });
});
