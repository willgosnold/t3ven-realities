import { describe, expect, test } from "bun:test";
import { sessionRoute, type Issue } from "./session.ts";

const trust = { login: "op@github", origins: ["https://bob.tail.ts.net"] };
const issued: string[] = [];
const issue: Issue = async (label) => {
  issued.push(label);
  return { token: "tok", sessionId: "sid", expiresAt: "2027-01-01T00:00:00.000Z" };
};
const route = sessionRoute({ trust, issue, labelPrefix: "t3ven", device: (ip) => (ip === "100.1.2.3" ? "pixel-8-pro" : null) });
const post = (headers: Record<string, string>, query = "?for=pocket") =>
  route(new Request(`http://127.0.0.1/t3ven/v1/session${query}`, { method: "POST", headers }));

describe("session route", () => {
  test("the operator over the tailnet gets a labelled session and whom it vouched for", async () => {
    issued.length = 0;
    const res = await post({ "tailscale-user-login": "op@github", "x-forwarded-for": "100.1.2.3" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ token: "tok", sessionId: "sid", expiresAt: "2027-01-01T00:00:00.000Z", login: "op@github", label: "t3ven-pocket-pixel-8-pro" });
    expect(issued).toEqual(["t3ven-pocket-pixel-8-pro"]);
  });

  test("the glasses' page on another origin can read its session", async () => {
    const res = await post({ "tailscale-user-login": "op@github", origin: "http://localhost:5173" }, "?for=glasses");
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
  });

  test("no tailnet identity is 401, and nothing is issued", async () => {
    issued.length = 0;
    expect((await post({})).status).toBe(401);
    expect((await post({ "tailscale-user-login": "friend@github" })).status).toBe(401);
    expect((await post({ "tailscale-user-login": "op@github", origin: "https://evil.example" })).status).toBe(401);
    expect(issued).toEqual([]);
  });

  test("funnel traffic is refused", async () => {
    expect((await post({ "tailscale-funnel-request": "?1", "tailscale-user-login": "op@github" })).status).toBe(403);
  });

  test("only POST, and only for the two apps", async () => {
    expect((await route(new Request("http://127.0.0.1/v1/session", { headers: { "tailscale-user-login": "op@github" } }))).status).toBe(405);
    expect((await post({ "tailscale-user-login": "op@github" }, "?for=shell")).status).toBe(400);
  });
});
