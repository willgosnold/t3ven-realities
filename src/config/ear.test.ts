import { describe, expect, test } from "bun:test";
import { earAllowed, earFor, loadEar, parseEar, saveEar } from "./ear.ts";
import { browserStore, type Origin } from "./session.ts";

const bob = "https://bob.tail3b824a.ts.net" as Origin;

describe("earFor", () => {
  test("defaults to /ear under the paired server's name, over wss", () => {
    expect(earFor({ address: null, secret: "s" }, bob)).toEqual({ url: "wss://bob.tail3b824a.ts.net/ear", secret: "s" });
    expect(earFor({ address: null, secret: "s" }, "http://100.81.1.81:3773" as Origin)?.url).toBe("ws://100.81.1.81:3773/ear");
  });

  test("an address the operator typed wins, even with no server paired", () => {
    expect(earFor({ address: "wss://ear.example/x", secret: "s" }, null)).toEqual({ url: "wss://ear.example/x", secret: "s" });
  });

  test("is null until the operator sets the ear up, or with nowhere to point it", () => {
    expect(earFor(null, bob)).toBeNull();
    expect(earFor({ address: null, secret: "s" }, null)).toBeNull();
  });

  test("over the tailnet the default ear needs no secret, and an ear set up by hand keeps its own", () => {
    expect(earFor(null, bob, true)).toEqual({ url: "wss://bob.tail3b824a.ts.net/ear", secret: "" });
    expect(earFor({ address: "wss://ear.example/x", secret: "s" }, bob, true)).toEqual({ url: "wss://ear.example/x", secret: "s" });
  });
});

describe("parseEar", () => {
  test("an empty or default address keeps the default", () => {
    expect(parseEar("", "s", bob, null)).toEqual({ ok: true, setting: { address: null, secret: "s" } });
    expect(parseEar(" wss://bob.tail3b824a.ts.net/ear/ ", "s", bob, null)).toEqual({ ok: true, setting: { address: null, secret: "s" } });
  });

  test("a bare host becomes wss, and any web or socket scheme is kept", () => {
    expect(parseEar("mac.tail3b824a.ts.net/ear", "s", bob, null)).toMatchObject({ setting: { address: "wss://mac.tail3b824a.ts.net/ear" } });
    expect(parseEar("http://100.81.1.81:8080", "s", bob, null)).toMatchObject({ setting: { address: "http://100.81.1.81:8080" } });
    expect(parseEar("ftp://bob/ear", "s", bob, null)).toMatchObject({ ok: false, field: "address" });
  });

  test("needs a secret the first time, and keeps the stored one when left empty", () => {
    expect(parseEar("", " ", bob, null)).toMatchObject({ ok: false, field: "secret" });
    expect(parseEar("", "", bob, { address: null, secret: "old" })).toEqual({ ok: true, setting: { address: null, secret: "old" } });
    expect(parseEar("", "new", bob, { address: null, secret: "old" })).toMatchObject({ setting: { secret: "new" } });
  });
});

test("only an ear under a whitelisted origin is reachable from a packaged build", () => {
  expect(earAllowed("wss://bob.tail3b824a.ts.net/ear")).toBe(true);
  expect(earAllowed("ws://100.81.1.81:3773/ear")).toBe(true);
  expect(earAllowed("wss://mac.tail3b824a.ts.net/ear")).toBe(false);
});

test("is stored, read back, and removed", async () => {
  const store = browserStore(undefined);
  expect(await loadEar(store)).toBeNull();
  await saveEar(store, { address: "wss://ear.example", secret: "s" });
  expect(await loadEar(store)).toEqual({ address: "wss://ear.example", secret: "s" });
  await saveEar(store, null);
  expect(await loadEar(store)).toBeNull();
});
