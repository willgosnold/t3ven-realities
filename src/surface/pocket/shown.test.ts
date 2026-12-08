import { expect, test } from "bun:test";
import type { Page } from "../../hud/page.ts";
import { G2 } from "../profile.ts";
import { press, show, type Shown } from "./shown.ts";

const menu = (title: string, cursor = 0): Page => ({
  strip: { text: title },
  body: {
    kind: "menu",
    cursor,
    items: [
      { label: "Open", target: { kind: "thread", threadId: "a" } },
      { label: "Talk", target: { kind: "talk", to: { kind: "thread", threadId: "a" } } },
      { label: "Settle", target: { kind: "card", threadId: "a", action: "settle" } },
    ],
  },
});
const card: Page = { strip: { text: "1/2 waiting" }, body: { kind: "text", text: "Redirect loop fixed." } };

const all = G2.gestures;
const scroll = (s: Shown | null, g: "next" | "previous") => press(s, g, all).shown;

test("on a list, scrolling moves the highlight and a tap carries that row's target", () => {
  let s = scroll(show(null, menu("web: a"), "list"), "next");
  s = scroll(s, "next");
  s = scroll(s, "next");
  expect(s?.selected).toBe(2);
  expect(press(s, "tap", all).msg).toEqual({ type: "tap", target: { kind: "card", threadId: "a", action: "settle" } });
  expect(scroll(scroll(scroll(s, "previous"), "previous"), "previous")?.selected).toBe(0);
});

test("on a list a scroll never reaches the loop; on a text page it is a scroll at an edge", () => {
  expect(press(show(null, menu("web: a"), "list"), "next", all).msg).toBeNull();
  const text = show(null, card, "list");
  expect(press(text, "next", all).msg).toEqual({ type: "scroll", edge: "bottom" });
  expect(press(text, "previous", all).msg).toEqual({ type: "scroll", edge: "top" });
  expect(press(text, "tap", all).msg).toEqual({ type: "tap", target: null });
});

test("a text update keeps the highlight, and a rebuild puts it back on the first row", () => {
  const s = scroll(show(null, menu("web: a"), "list"), "next")!;
  expect(show(s, menu("web: a  Sent"), "list").selected).toBe(1);
  expect(show(s, card, "list").selected).toBe(0);
  expect(show(show(s, card, "list"), menu("web: a"), "list").selected).toBe(0);
});

test("a gesture missing from the profile does nothing", () => {
  const noHold = all.filter((g) => g !== "hold");
  expect(press(show(null, card, "list"), "hold.start", noHold).msg).toBeNull();
  expect(press(show(null, card, "list"), "hold.start", all).msg).toEqual({ type: "hold.start" });
});

test("on a text menu a scroll reaches the loop, which moves the cursor, and a tap carries the cursor's row", () => {
  const s = show(null, menu("web: a", 2), "text");
  expect(s.boxes.some((b) => b.kind === "list")).toBe(false);
  expect(press(s, "next", all).msg).toEqual({ type: "scroll", edge: "bottom" });
  expect(press(s, "tap", all).msg).toEqual({ type: "tap", target: { kind: "card", threadId: "a", action: "settle" } });
  expect(press(show(null, card, "text"), "tap", all).msg).toEqual({ type: "tap", target: null });
});
