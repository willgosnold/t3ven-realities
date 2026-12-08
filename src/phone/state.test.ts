import { describe, expect, test } from "bun:test";
import type { Origin, Session } from "../config/session.ts";
import { unpaired, type PhoneState } from "./state.ts";

const session: Session = {
  source: "paired",
  origin: "https://bob.tail3b824a.ts.net" as Origin,
  token: "secret",
  serverName: "bob",
  sessionId: "s-1",
  expiresAt: null,
  pairedAt: null,
};

describe("unpaired", () => {
  const states: PhoneState[] = [
    { kind: "unpaired", address: "", notice: null, keep: null },
    { kind: "pairing", origin: session.origin, keep: null },
    { kind: "failed", error: { kind: "rejected", origin: session.origin }, address: "", keep: null },
    { kind: "ended", session, reason: "revoked" },
  ];

  test("says why the HUD cannot show threads, and never carries the token", () => {
    expect(states.map(unpaired)).toEqual([
      { kind: "unpaired" },
      { kind: "pairing", host: "bob.tail3b824a.ts.net" },
      { kind: "unpaired" },
      { kind: "ended", server: "bob" },
    ]);
    for (const state of states) expect(JSON.stringify(unpaired(state))).not.toContain(session.token);
  });

  test("the HUD keeps the glasses while paired, or while an old session still works during a re-pair", () => {
    expect(unpaired({ kind: "paired", session, live: { connection: "live", needsYou: 0 } })).toBeNull();
    expect(unpaired({ kind: "unpaired", address: "", notice: null, keep: session })).toBeNull();
    expect(unpaired({ kind: "pairing", origin: session.origin, keep: session })).toBeNull();
  });
});
