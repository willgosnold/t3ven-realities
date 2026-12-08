import { describe, expect, test } from "bun:test";
import { ALLOWED_ORIGINS, checkSession, claimSession, pair, parsePairing, type PairingRequest } from "./pairing.ts";
import type { Origin, Session } from "./session.ts";

const CODE = "Q8RZ3NWD5KTC";
const ok = (origin: string, code = CODE) => ({ ok: true as const, request: { origin: origin as Origin, code } });

describe("parsePairing", () => {
  test("reads a pairing link pasted into either field", () => {
    const link = `http://100.81.1.81:3773/pair#token=${CODE}`;
    expect(parsePairing(link, "")).toEqual(ok("http://100.81.1.81:3773"));
    expect(parsePairing("", link)).toEqual(ok("http://100.81.1.81:3773"));
  });

  test("reads everything t3 pair prints", () => {
    const printed = [
      "Pairing with bob (https://bob.tail3b824a.ts.net).",
      "",
      "█▀▄ qr art",
      "",
      `Pairing URL: https://bob.tail3b824a.ts.net/pair#token=${CODE}`,
      `App link: t3code://pair?pairingUrl=https%3A%2F%2Fbob.tail3b824a.ts.net%2Fpair%23token%3D${CODE}`,
      `Token: ${CODE}`,
      "Expires: 2026-12-08T00:00:00.000Z",
    ].join("\n");
    expect(parsePairing(printed, "")).toEqual(ok("https://bob.tail3b824a.ts.net"));
  });

  test("reads a t3code app link on any channel", () => {
    const inner = encodeURIComponent(`https://bob.example.ts.net:8443/pair#token=${CODE}`);
    expect(parsePairing(`t3code-nightly://pair?pairingUrl=${inner}`, "")).toEqual(ok("https://bob.example.ts.net:8443"));
  });

  test("reads a hosted link that names the backend in ?host=", () => {
    expect(parsePairing(`https://app.t3.codes/pair?host=bob.example.ts.net#token=${CODE}`, "")).toEqual(
      ok("https://bob.example.ts.net"),
    );
  });

  test("reads what t3 auth pairing create prints, pasted into the code field", () => {
    const printed = `Issued client pairing token 9f1c.\nToken: ${CODE}\nExpires at: 2026-12-08T00:00:00.000Z\n`;
    expect(parsePairing("bob.tail3b824a.ts.net", printed)).toEqual(ok("https://bob.tail3b824a.ts.net"));
    const json = JSON.stringify({ id: "9f1c", credential: CODE, scopes: [], expiresAt: "2026-12-08T00:00:00.000Z" });
    expect(parsePairing("bob.tail3b824a.ts.net", json)).toEqual(ok("https://bob.tail3b824a.ts.net"));
  });

  test("takes a typed address and a code typed in groups", () => {
    expect(parsePairing(" 100.81.1.81:3773 ", "q8rz 3nwd 5ktc")).toEqual(ok("http://100.81.1.81:3773", "q8rz3nwd5ktc"));
    expect(parsePairing("https://bob.tail3b824a.ts.net/", "Q8RZ-3NWD-5KTC")).toEqual(
      ok("https://bob.tail3b824a.ts.net", "Q8RZ-3NWD-5KTC"),
    );
  });

  test("guesses http for IPs and localhost, https for names", () => {
    expect(parsePairing("localhost:3773", CODE)).toEqual(ok("http://localhost:3773"));
    expect(parsePairing("bob.tail3b824a.ts.net", CODE)).toEqual(ok("https://bob.tail3b824a.ts.net"));
  });

  test("says which field is wrong and why", () => {
    expect(parsePairing("", CODE)).toMatchObject({ ok: false, field: "address" });
    expect(parsePairing("http://", CODE)).toMatchObject({ ok: false, field: "address" });
    expect(parsePairing("ftp://bob", CODE)).toMatchObject({ ok: false, field: "address" });
    expect(parsePairing("bob.tail3b824a.ts.net", "  ")).toMatchObject({ ok: false, field: "code" });
    expect(parsePairing("https://bob.tail3b824a.ts.net/pair", "")).toMatchObject({ ok: false, field: "code" });
  });
});

type Route = (init?: RequestInit) => Response | Promise<Response>;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function fakeServer(routes: Record<string, Route>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const route = routes[new URL(url).pathname];
    if (!route) throw new TypeError("Failed to fetch");
    return route(init);
  };
  return { fetch, calls };
}

const NOW = Date.parse("2026-12-08T12:00:00Z");
const request: PairingRequest = { origin: "https://bob.tail3b824a.ts.net" as Origin, code: CODE };
const t3 = (overrides: Record<string, Route> = {}) =>
  fakeServer({
    "/.well-known/t3/environment": () => json(200, { label: "bob" }),
    "/oauth/token": () => json(200, { access_token: "secret", token_type: "Bearer", expires_in: 2_592_000 }),
    "/api/auth/session": () =>
      json(200, { authenticated: true, sessionId: "s-1", expiresAt: "2027-01-07T12:00:00.000Z" }),
    ...overrides,
  });

describe("pair", () => {
  test("trades the code for a session with only the scopes the glasses need", async () => {
    const server = t3();
    const result = await pair(request, { fetch: server.fetch, now: () => NOW });
    expect(result).toEqual({
      ok: true,
      session: {
        source: "paired",
        origin: request.origin,
        token: "secret",
        serverName: "bob",
        sessionId: "s-1",
        expiresAt: Date.parse("2027-01-07T12:00:00.000Z"),
        pairedAt: NOW,
      },
    });
    const body = new URLSearchParams(String(server.calls[1]!.init!.body));
    expect(body.get("subject_token")).toBe(CODE);
    expect(body.get("scope")).toBe("orchestration:read orchestration:operate");
  });

  test("falls back to expires_in when the session read fails", async () => {
    const server = t3({ "/api/auth/session": () => json(500, {}) });
    const result = await pair(request, { fetch: server.fetch, now: () => NOW });
    expect(result.ok && result.session.expiresAt).toBe(NOW + 2_592_000_000);
  });

  test("a used or wrong code is rejected", async () => {
    const server = t3({ "/oauth/token": () => json(401, { code: "auth_invalid", reason: "invalid_credential" }) });
    expect(await pair(request, { fetch: server.fetch, now: () => NOW })).toEqual({
      ok: false,
      error: { kind: "rejected", origin: request.origin },
    });
  });

  test("tells a server that is down from one this build may not reach", async () => {
    const down = fakeServer({});
    const allowed = await pair(request, { fetch: down.fetch, now: () => NOW });
    expect(allowed).toEqual({ ok: false, error: { kind: "unreachable", origin: request.origin, allowed: true } });
    const elsewhere = { ...request, origin: "https://other.example.com" as Origin };
    expect(await pair(elsewhere, { fetch: down.fetch, now: () => NOW })).toMatchObject({
      error: { kind: "unreachable", allowed: false },
    });
  });

  test("a server that does not answer as T3 is named as such", async () => {
    const server = t3({ "/.well-known/t3/environment": () => new Response("<html>", { status: 200 }) });
    expect(await pair(request, { fetch: server.fetch, now: () => NOW })).toMatchObject({ error: { kind: "not-t3" } });
  });
});

describe("checkSession", () => {
  const session: Session = {
    source: "paired",
    origin: request.origin,
    token: "secret",
    serverName: "bob",
    sessionId: "s-1",
    expiresAt: NOW + 1000,
    pairedAt: NOW - 1000,
  };

  test("live while the server accepts the token", async () => {
    expect(await checkSession(session, { fetch: t3().fetch, now: () => NOW })).toEqual({
      kind: "live",
      expiresAt: Date.parse("2027-01-07T12:00:00.000Z"),
    });
  });

  test("dead and revoked when the server refuses it before its end date", async () => {
    for (const route of [() => json(401, {}), () => json(200, { authenticated: false })]) {
      const server = t3({ "/api/auth/session": route });
      expect(await checkSession(session, { fetch: server.fetch, now: () => NOW })).toEqual({ kind: "dead", reason: "revoked" });
    }
  });

  test("dead and expired once its end date has passed", async () => {
    const server = t3({ "/api/auth/session": () => json(401, {}) });
    expect(await checkSession(session, { fetch: server.fetch, now: () => NOW + 5000 })).toEqual({
      kind: "dead",
      reason: "expired",
    });
  });

  test("unreachable is not dead: a phone off the tailnet keeps its session", async () => {
    expect(await checkSession(session, { fetch: fakeServer({}).fetch, now: () => NOW })).toEqual({ kind: "unreachable" });
  });
});

test("ALLOWED_ORIGINS matches the http(s) origins in app.json's network whitelist", async () => {
  const manifest = (await Bun.file(new URL("../../app.json", import.meta.url)).json()) as {
    permissions: { name: string; whitelist?: string[] }[];
  };
  expect(manifest.permissions.find((p) => p.name === "network")?.whitelist?.filter((o) => !o.startsWith("ws"))).toEqual([...ALLOWED_ORIGINS]);
});

describe("claimSession", () => {
  const bob = "https://bob.tail3b824a.ts.net" as Origin;
  const NOW = Date.parse("2026-12-08T12:00:00Z");
  const asked: { url: string; method: string | undefined; headers: unknown }[] = [];
  const fetchAs = (status: number, body: object) => async (url: string, init?: RequestInit) => {
    asked.push({ url, method: init?.method, headers: init?.headers });
    if (url.endsWith("/.well-known/t3/environment")) return Response.json({ label: "bob" });
    return Response.json(body, { status });
  };

  test("the pocket service's session becomes a stored tailnet session, with nothing typed", async () => {
    asked.length = 0;
    const body = { token: "tok", sessionId: "s-9", expiresAt: "2027-01-07T12:00:00.000Z", login: "op@github", label: "t3ven-pocket-pixel" };
    const result = await claimSession(bob, { fetch: fetchAs(200, body), now: () => NOW, app: "pocket" });
    expect(result).toEqual({
      ok: true,
      session: { source: "tailnet", origin: bob, token: "tok", serverName: "bob", sessionId: "s-9", expiresAt: Date.parse(body.expiresAt), pairedAt: NOW, login: "op@github" },
    });
    expect(asked[0]).toEqual({ url: "https://bob.tail3b824a.ts.net/t3ven/v1/session?for=pocket", method: "POST", headers: undefined });
  });

  test("an address that does not vouch, or has no pocket service, says so", async () => {
    for (const status of [401, 403, 404]) {
      expect(await claimSession(bob, { fetch: fetchAs(status, { error: "no" }), now: () => NOW, app: "glasses" })).toEqual({ ok: false, error: { kind: "not-tailnet", origin: bob } });
    }
  });

  test("a network failure is unreachable, and a broken answer is a server problem", async () => {
    const down = async () => {
      throw new TypeError("fetch failed");
    };
    expect(await claimSession(bob, { fetch: down, now: () => NOW, app: "pocket" })).toEqual({ ok: false, error: { kind: "unreachable", origin: bob, allowed: true } });
    expect(await claimSession(bob, { fetch: fetchAs(502, { error: "T3 did not issue a session" }), now: () => NOW, app: "pocket" })).toEqual({ ok: false, error: { kind: "server", origin: bob, status: 502 } });
  });
});
