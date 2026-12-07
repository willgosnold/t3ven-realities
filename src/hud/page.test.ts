import { describe, expect, test } from "bun:test";
import { layout, patch, SCREEN_H, type Container, type Page } from "./page.ts";
import { textWidth } from "./text.ts";

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `row ${i}` }));
const byName = (cs: Container[], name: string) => cs.find((c) => c.name === name)!;

describe("layout", () => {
  test("a strip takes the top line and the list hugs it, sized to its rows until they overflow", () => {
    const home = (n: number) => layout({ strip: { text: "!1 ?0 >2", aside: "live" }, body: { kind: "list", items: rows(n) } });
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
    const [body] = layout({ body: { kind: "text", text: "hi" } });
    expect(body).toMatchObject({ kind: "text", y: 0, h: SCREEN_H, capture: true });
  });

  test("choices follow the detail, which grows with its text until the choices would not fit", () => {
    const page = (detail: string, n = 2): Container[] =>
      layout({ strip: { text: "s" }, body: { kind: "choice", detail, items: rows(n) } });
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
    const list = layout({ body: { kind: "list", items: [long, ...rows(30)] } })[0]!;
    if (list.kind !== "list") throw new Error("expected a list");
    expect(list.items).toHaveLength(20);
    expect(list.items[0]).toStartWith("cafe - xxx");
    expect(list.items.every((s) => /^[\x20-\x7e]{1,63}$/.test(s))).toBe(true);

    const text = layout({ body: { kind: "text", text: "“q” " + "y".repeat(5000) } })[0]!;
    expect(text.kind === "text" && new TextEncoder().encode(text.content).length).toBe(999);
    expect(text.kind === "text" && text.content).toStartWith('"q" yyy');
  });

  test("an empty list still has one row, since the firmware needs one", () => {
    const list = layout({ body: { kind: "list", items: [] } })[0]!;
    expect(list.kind === "list" && list.items.length).toBe(1);
  });

  test("the strip keeps the aside at the right edge and cuts long text to one line", () => {
    const line = (text: string, aside?: string) => {
      const c = byName(layout({ strip: { text, aside }, body: { kind: "text", text: "" } }), "strip");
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

describe("patch", () => {
  const home = (strip: string, labels: string[]): Container[] =>
    layout({ strip: { text: strip, aside: "live" }, body: { kind: "list", items: labels.map((label) => ({ label })) } });

  test("nothing to send when the layout is the same", () => {
    expect(patch(home("!1", ["a"]), home("!1", ["a"]))).toEqual({ kind: "none" });
  });

  test("text changes upgrade in place, only the containers that changed", () => {
    const p = patch(home("!1", ["a"]), home("!2", ["a"]));
    expect(p.kind === "upgrade" && p.texts.map((c) => c.name)).toEqual(["strip"]);
  });

  test("a list change, a new structure, or a first paint rebuilds", () => {
    expect(patch(home("!1", ["a"]), home("!1", ["b"])).kind).toBe("rebuild");
    expect(patch(home("!1", ["a"]), layout({ strip: { text: "!1" }, body: { kind: "text", text: "a" } })).kind).toBe("rebuild");
    expect(patch(null, home("!1", ["a"])).kind).toBe("rebuild");
  });
});
