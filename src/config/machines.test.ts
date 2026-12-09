import { describe, expect, test } from "bun:test";
import { listMachines, machineLine, pairMachine } from "./machines.ts";
import type { Origin } from "./session.ts";

const BOB = "https://bob.example.ts.net" as Origin;
const LAPTOP = "https://laptop.example.ts.net" as Origin;

/** A world of servers by origin: each path answers as given, anything else is unreachable. */
function world(routes: Record<string, (init?: RequestInit) => Response>) {
  const asked: string[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    const key = url.split("?")[0]!;
    asked.push(url);
    const answer = routes[key];
    if (!answer) throw new TypeError("fetch failed");
    return answer(init);
  };
  return { fetch, asked };
}

const t3At = (origin: string, accepts: string) => ({
  [`${origin}/.well-known/t3/environment`]: () => Response.json({ label: "laptop" }),
  [`${origin}/oauth/token`]: (init?: RequestInit) =>
    new URLSearchParams(String(init?.body)).get("subject_token") === accepts
      ? Response.json({ access_token: "laptop-token", expires_in: 86_400 })
      : Response.json({ error: "invalid_grant" }, { status: 400 }),
  [`${origin}/api/auth/session`]: () => Response.json({ authenticated: true, sessionId: "s1", expiresAt: "2027-01-01T00:00:00.000Z" }),
});
const credential = (urls: string[]) => ({ [`${BOB}/t3ven/v1/machines/pair`]: () => Response.json({ type: "credential", urls, credential: "ONE-TIME" }) });
const opts = (fetch: ReturnType<typeof world>["fetch"], allowed = (_: Origin) => true) => ({ fetch, now: () => 0, allowed, clientLabel: "T3ven glasses" });

describe("machines: listing", () => {
  test("the home server's links, as its pocket service lists them", async () => {
    const w = world({ [`${BOB}/t3ven/v1/machines`]: () => Response.json({ machines: [{ id: "env-laptop", label: "laptop", urls: [LAPTOP], lastReachedAt: null }, { id: "" }] }) });
    expect(await listMachines(BOB, w)).toEqual([{ id: "env-laptop", label: "laptop", urls: [LAPTOP], lastReachedAt: null }]);
  });

  test("no answer, or no vouching for the operator, lists nothing new", async () => {
    expect(await listMachines(BOB, world({}))).toBeNull();
    expect(await listMachines(BOB, world({ [`${BOB}/t3ven/v1/machines`]: () => Response.json({}, { status: 401 }) }))).toBeNull();
  });
});

describe("machines: a session on another machine", () => {
  test("the home server's credential, redeemed at the machine itself", async () => {
    const w = world({ ...credential([LAPTOP]), ...t3At(LAPTOP, "ONE-TIME") });
    const got = await pairMachine(BOB, "env-laptop", opts(w.fetch));
    expect(got.ok && got.session.origin).toBe(LAPTOP);
    expect(got.ok && got.session.token).toBe("laptop-token");
    expect(w.asked).toContain(`${BOB}/t3ven/v1/machines/pair?id=env-laptop`);
  });

  test("an address that does not answer gives way to the next", async () => {
    const w = world({ ...credential(["http://100.64.0.9:3773", LAPTOP]), ...t3At(LAPTOP, "ONE-TIME") });
    const got = await pairMachine(BOB, "env-laptop", opts(w.fetch));
    expect(got.ok && got.session.origin).toBe(LAPTOP);
  });

  test("a link below full access is refused, with the reason", async () => {
    const w = world({ [`${BOB}/t3ven/v1/machines/pair`]: () => Response.json({ type: "unsupported", reason: "link_access" }) });
    expect(await pairMachine(BOB, "env-laptop", opts(w.fetch))).toEqual({ ok: false, refused: "link_access" });
  });

  test("an address outside the build's network list is refused before anything is sent there", async () => {
    const w = world({ ...credential([LAPTOP]), ...t3At(LAPTOP, "ONE-TIME") });
    expect(await pairMachine(BOB, "env-laptop", opts(w.fetch, () => false))).toEqual({ ok: false, refused: "not-listed" });
    expect(w.asked.some((u) => u.startsWith(LAPTOP))).toBe(false);
  });

  test("a machine that is asleep is unreachable, not refused", async () => {
    expect(await pairMachine(BOB, "env-laptop", opts(world(credential([LAPTOP])).fetch))).toMatchObject({ ok: false, error: { kind: "unreachable" } });
    const w = world({ [`${BOB}/t3ven/v1/machines/pair`]: () => Response.json({ type: "unsupported", reason: "unreachable" }) });
    expect(await pairMachine(BOB, "env-laptop", opts(w.fetch))).toEqual({ ok: false, unreachable: true });
  });

  test("a credential the machine turns away is refused", async () => {
    const w = world({ ...credential([LAPTOP]), ...t3At(LAPTOP, "ANOTHER") });
    expect(await pairMachine(BOB, "env-laptop", opts(w.fetch))).toEqual({ ok: false, refused: "rejected" });
  });
});

describe("machines: the phone's line", () => {
  const NOW = Date.UTC(2026, 11, 9, 15, 0);
  test("connected, asleep since when it was last seen, refused with what to do", () => {
    expect(machineLine({ kind: "connected" }, NOW)).toMatchObject({ status: "Connected", tone: "ok" });
    expect(machineLine({ kind: "asleep", since: NOW - 3_600_000 }, NOW).status).toMatch(/^Asleep since \d/);
    expect(machineLine({ kind: "asleep", since: null }, NOW).status).toBe("Asleep");
    expect(machineLine({ kind: "refused", why: "link_access" }, NOW)).toMatchObject({ status: "Refused", tone: "bad", detail: expect.stringContaining("full access") });
  });
});
