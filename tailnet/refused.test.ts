import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { refusalLog } from "./refused.ts";
import { sessionRoute } from "./session.ts";
import { liveTrust } from "./trust.ts";

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

/** A pocket service over a tailnet.json of its own: the session route and the refused list. */
function pocket(seed?: object) {
  const dir = mkdtempSync(join(tmpdir(), "refused-"));
  dirs.push(dir);
  const file = join(dir, "tailnet.json");
  if (seed) writeFileSync(file, JSON.stringify(seed));
  const trust = liveTrust("op@github", ["https://bob.tail.ts.net"], file);
  let clock = Date.parse("2026-12-08T20:00:00Z");
  const refused = refusalLog({ trust, file, now: () => clock });
  const session = sessionRoute({ trust, issue: async () => ({ token: "tok", sessionId: "sid", expiresAt: "2027-01-01T00:00:00Z" }), labelPrefix: "t3ven-test", device: () => null, refused });
  const claim = (headers: Record<string, string>) => session(new Request("http://127.0.0.1/t3ven/v1/session?for=glasses", { method: "POST", headers }));
  const list = async (headers: Record<string, string> = {}) =>
    ((await (await refused.route(new Request("http://127.0.0.1/t3ven/v1/refused", { headers }))).json()) as { refused: { origin: string; count: number; lastAt: number }[] }).refused;
  const allow = (origin: string, headers: Record<string, string>) =>
    refused.route(new Request(`http://127.0.0.1/t3ven/v1/refused?allow=${encodeURIComponent(origin)}`, { method: "POST", headers }));
  return { file, claim, list, allow, tick: (ms: number) => (clock += ms) };
}

const EVEN = { "tailscale-user-login": "op@github", origin: "https://even.example" };
const POCKET = { "tailscale-user-login": "op@github", origin: "https://bob.tail.ts.net" };

test("a page refused with the operator's login is remembered with a count and the last time; others are not", async () => {
  const p = pocket();
  expect((await p.claim(EVEN)).status).toBe(401);
  p.tick(60_000);
  expect((await p.claim(EVEN)).status).toBe(401);
  expect((await p.claim({ "tailscale-user-login": "friend@github", origin: "https://friend.example" })).status).toBe(401);
  expect((await p.claim({ origin: "https://nologin.example" })).status).toBe(401);
  expect(await p.list()).toEqual([{ origin: "https://even.example", count: 2, lastAt: Date.parse("2026-12-08T20:01:00Z") }]);
});

test("a refused page can read the list, so the glasses can report their own refusal, but cannot allow itself", async () => {
  const p = pocket();
  await p.claim(EVEN);
  expect((await p.list(EVEN)).map((r) => r.origin)).toEqual(["https://even.example"]);
  expect((await p.allow("https://even.example", EVEN)).status).toBe(401);
  expect((await p.allow("https://even.example", { "tailscale-user-login": "friend@github" })).status).toBe(401);
  expect((await p.claim(EVEN)).status).toBe(401);
});

test("the operator's own page allows it: tailnet.json gains the origin, mode 0600, keeping what it held, and the same request then passes", async () => {
  const p = pocket({ login: "op@github", origins: ["https://kept.example"] });
  await p.claim(EVEN);
  const res = await p.allow("https://even.example", POCKET);
  expect(res.status).toBe(200);
  expect(JSON.parse(readFileSync(p.file, "utf8"))).toEqual({ login: "op@github", origins: ["https://kept.example", "https://even.example"] });
  expect(statSync(p.file).mode & 0o777).toBe(0o600);
  expect((await p.claim(EVEN)).status).toBe(200);
  expect(await p.list()).toEqual([]);
});

test("only an origin this service refused may be allowed, and never the null origin every sandboxed page shares", async () => {
  const p = pocket();
  expect((await p.allow("https://never.example", POCKET)).status).toBe(404);
  await p.claim({ "tailscale-user-login": "op@github", origin: "null" });
  expect((await p.list()).map((r) => r.origin)).toEqual(["null"]);
  expect((await p.allow("null", POCKET)).status).toBe(400);
});
