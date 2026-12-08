import { G2, withHardware } from "../surface/profile.ts";

const SCREEN_H = G2.screen.h;
const LEVELS = withHardware(G2, { ...G2.hardware, levels: true });
import { describe, expect, test } from "bun:test";
import { layout, PACE, paceMs, paintWait, patch, type Container, type Page, type TextBox } from "./page.ts";
import { textWidth } from "./text.ts";

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `row ${i}` }));
const byName = (cs: Container[], name: string) => cs.find((c) => c.name === name)!;

describe("layout", () => {
  test("a strip takes the top line and the list hugs it, sized to its rows until they overflow", () => {
    const home = (n: number) => layout({ strip: { text: "!1 ?0 >2", aside: "live" }, body: { kind: "list", items: rows(n) } }, G2);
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
    const [body] = layout({ body: { kind: "text", text: "hi" } }, G2);
    expect(body).toMatchObject({ kind: "text", y: 0, h: SCREEN_H, capture: true });
  });

  test("choices follow the detail, which grows with its text until the choices would not fit", () => {
    const page = (detail: string, n = 2): Container[] =>
      layout({ strip: { text: "s" }, body: { kind: "choice", detail, items: rows(n) } }, G2);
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
    const list = layout({ body: { kind: "list", items: [long, ...rows(30)] } }, G2)[0]!;
    if (list.kind !== "list") throw new Error("expected a list");
    expect(list.items).toHaveLength(20);
    expect(list.items[0]).toStartWith("cafe - xxx");
    expect(list.items.every((s) => /^[\x20-\x7e]{1,63}$/.test(s))).toBe(true);

    const text = layout({ body: { kind: "text", text: "“q” " + "y".repeat(5000) } }, G2)[0]!;
    expect(text.kind === "text" && new TextEncoder().encode(text.content).length).toBe(999);
    expect(text.kind === "text" && text.content).toStartWith('"q" yyy');
  });

  test("an empty list still has one row, since the firmware needs one", () => {
    const list = layout({ body: { kind: "list", items: [] } }, G2)[0]!;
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
    layout({ strip: { text: strip, aside: "live" }, body: { kind: "list", items: labels.map((label) => ({ label })) } }, G2);

  test("nothing to send when the layout is the same", () => {
    expect(patch(home("!1", ["a"]), home("!1", ["a"]))).toEqual({ kind: "none" });
  });

  test("text changes upgrade in place, only the containers that changed", () => {
    const p = patch(home("!1", ["a"]), home("!2", ["a"]));
    expect(p.kind === "upgrade" && p.texts.map((c) => c.name)).toEqual(["strip"]);
  });

  test("a list change, a new structure, or a first paint rebuilds", () => {
    expect(patch(home("!1", ["a"]), home("!1", ["b"])).kind).toBe("rebuild");
    expect(patch(home("!1", ["a"]), layout({ strip: { text: "!1" }, body: { kind: "text", text: "a" } }, G2)).kind).toBe("rebuild");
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
    const row = layout({ body: { kind: "list", items: [{ label: "é".repeat(100) }] } }, with_({ glyphs: true }))[0]!;
    expect(row.kind === "list" && new TextEncoder().encode(row.items[0]!).length).toBeLessThanOrEqual(G2.list.itemBytes);
  });

  test("a data paint waits longer when text updates are slow, and a rebuild waits longest when rebuilds are slow", () => {
    const text = (t: string): Page => ({ strip: { text: "s" }, body: { kind: "text", text: t } });
    const list: Page = { strip: { text: "s" }, body: { kind: "list", items: [{ label: "a" }] } };
    const pace = (from: Page, to: Page, h: Partial<typeof G2.hardware>) => paceMs(layout(from, with_(h)), layout(to, with_(h)), with_(h));
    expect(pace(text("a"), text("b"), { update: true })).toBe(PACE.fastMs);
    expect(pace(text("a"), text("b"), { update: false })).toBe(PACE.slowMs);
    expect(pace(text("a"), list, { rebuild: true, update: true })).toBe(PACE.fastMs);
    expect(pace(text("a"), list, { rebuild: false, update: true })).toBe(PACE.rebuildMs);
  });
});

test("a tap that opens a menu paints at once on the slowest hardware, while data that would rebuild waits", () => {
  const slow = withHardware(G2, { ...G2.hardware, rebuild: false, update: false });
  const card = layout({ strip: { text: "1/2 done" }, body: { kind: "text", text: "Redirect loop fixed." } }, slow);
  const menu = layout({ strip: { text: "api: oauth" }, body: { kind: "list", items: [{ label: "Open" }, { label: "Talk" }] } }, slow);
  expect(patch(card, menu).kind).toBe("rebuild");
  expect(paintWait("input", card, menu, slow, 0)).toBe(0);
  expect(paintWait("data", card, menu, slow, 0)).toBe(PACE.rebuildMs);
  expect(paintWait("data", card, menu, slow, 1500)).toBe(PACE.rebuildMs - 1500);
});
