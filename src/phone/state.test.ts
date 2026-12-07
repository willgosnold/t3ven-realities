import { describe, expect, test } from "bun:test";
import type { Origin, Session } from "../config/session.ts";
import { glassesText, type PhoneState } from "./state.ts";

const session: Session = {
  source: "paired",
  origin: "https://bob.tail3b824a.ts.net" as Origin,
  token: "secret",
  serverName: "bob",
  sessionId: "s-1",
  expiresAt: null,
  pairedAt: null,
};

describe("glassesText", () => {
  const states: PhoneState[] = [
    { kind: "unpaired", address: "", notice: null, keep: null },
    { kind: "pairing", origin: session.origin, keep: null },
    { kind: "failed", error: { kind: "rejected", origin: session.origin }, address: "", keep: null },
    { kind: "ended", session, reason: "revoked" },
  ];

  test("before pairing, the glasses send the operator to the phone", () => {
    expect(glassesText(states[0]!)).toContain("Open T3ven on your phone");
    expect(glassesText(states[2]!)).toContain("Open T3ven on your phone");
  });

  test("a dead session tells the operator to pair again", () => {
    expect(glassesText(states[3]!)).toContain("pair again");
  });

  test("is ASCII, never shows the token, and fits the 1000-char create limit", () => {
    for (const state of states) {
      const text = glassesText(state)!;
      expect(text).toMatch(/^[\x20-\x7e\n]+$/);
      expect(text).not.toContain(session.token);
      expect(text.length).toBeLessThan(1000);
    }
  });

  test("the HUD keeps the glasses while paired, or while an old session still works during a re-pair", () => {
    expect(glassesText({ kind: "paired", session, live: { connection: "live", needsYou: 0 } })).toBeNull();
    expect(glassesText({ kind: "unpaired", address: "", notice: null, keep: session })).toBeNull();
    expect(glassesText({ kind: "pairing", origin: session.origin, keep: session })).toBeNull();
  });
});
