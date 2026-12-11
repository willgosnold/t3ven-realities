import { describe, expect, test } from "bun:test";
import { depth, place, step, type Direction, type Shelf, type Spot } from "./reader.ts";

/** Entries a (2 pages), b (1), c (3), oldest first, before a latest reply r of 2 pages. */
const PAGES: Record<string, number> = { a: 2, b: 1, c: 3 };
const shelf = (ids = ["a", "b", "c"], replyId = "r"): Shelf => ({ ids, replyId, pages: (id) => (id === null ? 2 : PAGES[id]!) });
const latest = (page = 0, replyId = "r"): Spot => ({ kind: "latest", replyId, page });
const entry = (id: string, page = 0): Spot => ({ kind: "entry", id, page });
const walk = (from: Spot | undefined, dirs: Direction[], s = shelf()) => dirs.reduce<Spot | undefined>((at, d) => step(at, d, s), from);
const times = (n: number, d: Direction): Direction[] => Array.from({ length: n }, () => d);

describe("stepping back", () => {
  test("pages back through the latest, then opens each entry before it on its first page", () => {
    expect(walk(latest(1), ["back"])).toEqual(latest(0));
    expect(walk(latest(1), times(2, "back"))).toEqual(entry("c"));
    expect(walk(latest(0), times(2, "back"))).toEqual(entry("b"));
    expect(walk(latest(0), times(3, "back"))).toEqual(entry("a"));
  });

  test("on a later page of an entry, pages back to its first before leaving it", () => {
    expect(walk(entry("c", 2), ["back"])).toEqual(entry("c", 1));
    expect(walk(entry("c", 2), times(3, "back"))).toEqual(entry("b"));
  });

  test("past the oldest entry it reaches the edge before it, and stays there", () => {
    expect(walk(entry("a"), ["back"])).toEqual({ kind: "edge", before: "a" });
    expect(walk(entry("a"), times(5, "back"))).toEqual({ kind: "edge", before: "a" });
  });

  test("with no entries, the latest's first page steps to the edge before it", () => {
    expect(step(latest(), "back", shelf([]))).toEqual({ kind: "edge", before: null });
  });
});

describe("stepping on", () => {
  test("reads every page of an entry, then the next newer one from its first page", () => {
    expect(walk(entry("a"), ["on"])).toEqual(entry("a", 1));
    expect(walk(entry("a"), times(2, "on"))).toEqual(entry("b"));
    expect(walk(entry("a"), times(3, "on"))).toEqual(entry("c"));
  });

  test("past the newest entry it returns to the latest, and stops at the latest's last page", () => {
    expect(walk(entry("c", 2), ["on"])).toEqual(latest(0));
    expect(walk(entry("c", 2), times(5, "on"))).toEqual(latest(1));
  });

  test("from the edge it opens the entry the edge stood before", () => {
    expect(step({ kind: "edge", before: "a" }, "on", shelf())).toEqual(entry("a"));
    expect(step({ kind: "edge", before: null }, "on", shelf([]))).toEqual(latest(0));
  });

  test("a long drag is many steps, and back then on returns where it started", () => {
    const back = walk(latest(1), times(3, "back"));
    expect(back).toEqual(entry("b"));
    expect(walk(back, times(1 + 3 + 1, "on"))).toEqual(latest(1));
  });
});

describe("holding the place", () => {
  test("an entry stays on screen by id when entries land before it or after it", () => {
    expect(place(entry("b"), shelf(["x", "y", "a", "b", "c", "d"]))).toEqual(entry("b"));
  });

  test("the edge becomes the entry that landed just before it", () => {
    expect(place({ kind: "edge", before: "a" }, shelf(["x", "y", "a", "b"]))).toEqual(entry("y"));
    expect(place({ kind: "edge", before: null }, shelf(["x"]))).toEqual(entry("x"));
    expect(place({ kind: "edge", before: "a" }, shelf())).toEqual({ kind: "edge", before: "a" });
  });

  test("a page past an entry's end is its last page", () => {
    expect(place(entry("c", 9), shelf())).toEqual(entry("c", 2));
  });

  test("an entry that is gone goes to the latest, and a new reply starts the latest on its first page", () => {
    expect(place(entry("gone", 1), shelf())).toEqual(latest(0));
    expect(place({ kind: "edge", before: "gone" }, shelf())).toEqual(latest(0));
    expect(place(latest(1, "old"), shelf())).toEqual(latest(0));
    expect(place(latest(1), shelf())).toEqual(latest(1));
    expect(place(undefined, shelf())).toEqual(latest(0));
  });
});

describe("depth: how near the oldest entry held", () => {
  test("counts entries from the oldest; the edge is at it; the latest is not near it", () => {
    expect(depth(entry("a"), ["a", "b", "c"])).toBe(0);
    expect(depth(entry("c", 2), ["a", "b", "c"])).toBe(2);
    expect(depth({ kind: "edge", before: "a" }, ["a", "b"])).toBe(0);
    expect(depth({ kind: "edge", before: "a" }, ["x", "y", "a"])).toBe(1);
    expect(depth({ kind: "edge", before: null }, [])).toBe(0);
    expect(depth(latest(), ["a"])).toBeNull();
    expect(depth(undefined, ["a"])).toBeNull();
    expect(depth(entry("gone"), ["a"])).toBeNull();
  });
});
