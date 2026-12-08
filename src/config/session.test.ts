import { describe, expect, test } from "bun:test";
import {
  browserStore,
  bridgeStore,
  forgetSession,
  loadSession,
  pickStore,
  RENEW_WARNING_MS,
  saveSession,
  sessionClock,
  type Origin,
  type Session,
} from "./session.ts";

const NOW = Date.parse("2026-12-08T12:00:00Z");
const paired: Session = {
  source: "paired",
  origin: "https://bob.tail3b824a.ts.net" as Origin,
  token: "secret",
  serverName: "bob",
  sessionId: "s-1",
  expiresAt: NOW + 30 * 86_400_000,
  pairedAt: NOW,
};
const dev = { origin: "http://100.81.1.81:3773/", token: "dev-token" };

/** The Even app bridge as the SDK types it: strings only, "" when nothing is stored. */
function fakeBridge() {
  const data = new Map<string, string>();
  return {
    data,
    getLocalStorage: async (key: string) => data.get(key) ?? "",
    setLocalStorage: async (key: string, value: string) => (data.set(key, value), true),
  };
}

describe("sessions survive a restart", () => {
  test("a saved session loads back from bridge storage", async () => {
    const bridge = fakeBridge();
    await saveSession(bridgeStore(bridge), paired);
    expect(await loadSession(bridgeStore(bridge), dev)).toEqual(paired);
  });

  test("a session the tailnet vouched for loads back with its login", async () => {
    const bridge = fakeBridge();
    const tailnet: Session = { ...paired, source: "tailnet", login: "op@github" };
    await saveSession(bridgeStore(bridge), tailnet);
    expect(await loadSession(bridgeStore(bridge), dev)).toEqual(tailnet);
  });

  test("forgetting falls back to the .env.local dev session, then to nothing", async () => {
    const store = bridgeStore(fakeBridge());
    await saveSession(store, paired);
    await forgetSession(store);
    expect(await loadSession(store, dev)).toMatchObject({ source: "dev", origin: "http://100.81.1.81:3773", token: "dev-token" });
    expect(await loadSession(store, {})).toBeNull();
  });

  test("a dev session is never written to storage", async () => {
    const bridge = fakeBridge();
    const store = bridgeStore(bridge);
    await saveSession(store, (await loadSession(store, dev))!);
    expect([...bridge.data.values()].filter(Boolean)).toEqual([]);
  });

  test("garbage in storage reads as nothing stored", async () => {
    const bridge = fakeBridge();
    bridge.data.set("t3ven.session.v1", "{not json");
    expect(await loadSession(bridgeStore(bridge))).toBeNull();
    bridge.data.set("t3ven.session.v1", JSON.stringify({ ...paired, origin: "javascript:alert(1)" }));
    expect(await loadSession(bridgeStore(bridge))).toBeNull();
  });
});

describe("pickStore", () => {
  test("uses the Even app's storage when the bridge answers", async () => {
    const bridge = fakeBridge();
    await saveSession(await pickStore(bridge), paired);
    expect(bridge.data.get("t3ven.session.v1")).toContain('"serverName":"bob"');
  });

  test("falls back to browser storage when the bridge throws, hangs, or is absent", async () => {
    const throwing = { ...fakeBridge(), getLocalStorage: () => Promise.reject(new Error("no host")) };
    const hanging = { ...fakeBridge(), getLocalStorage: () => new Promise<string>(() => {}) };
    for (const bridge of [throwing, hanging, null]) {
      const store = await pickStore(bridge, 20);
      await saveSession(store, paired);
      expect(await loadSession(store)).toEqual(paired);
    }
  });

  test("browser storage that throws still holds the session for this launch", async () => {
    const broken = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    } as unknown as Storage;
    const store = browserStore(broken);
    await saveSession(store, paired);
    expect(await loadSession(store)).toEqual(paired);
  });
});

describe("sessionClock", () => {
  test("ok, then ending in the last three days, then expired", () => {
    const end = paired.expiresAt!;
    expect(sessionClock(paired, NOW)).toBe("ok");
    expect(sessionClock(paired, end - RENEW_WARNING_MS - 1)).toBe("ok");
    expect(sessionClock(paired, end - RENEW_WARNING_MS)).toBe("ending");
    expect(sessionClock(paired, end - 1)).toBe("ending");
    expect(sessionClock(paired, end)).toBe("expired");
  });

  test("a session with no known end never expires on the clock alone", () => {
    expect(sessionClock({ ...paired, expiresAt: null }, Number.MAX_SAFE_INTEGER)).toBe("ok");
  });
});
