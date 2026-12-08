import { describe, expect, test } from "bun:test";
import { admit, caller, type Trust } from "./trust.ts";

const trust: Trust = { login: "op@github", origins: ["https://bob.tail.ts.net"] };
const req = (headers: Record<string, string>) => new Request("http://127.0.0.1/x", { headers });
const yes = () => true;
const no = () => false;

describe("caller", () => {
  test("the operator's login through Serve is the operator", () => {
    expect(caller(new Headers({ "tailscale-user-login": "op@github" }), trust)).toEqual({ kind: "operator", login: "op@github" });
  });

  test("another login, a shared-in user, or no header is not", () => {
    expect(caller(new Headers({ "tailscale-user-login": "friend@github" }), trust).kind).toBe("unknown");
    expect(caller(new Headers(), trust).kind).toBe("unknown");
  });

  test("nobody is the operator when no login is configured", () => {
    expect(caller(new Headers({ "tailscale-user-login": "op@github" }), null).kind).toBe("unknown");
  });

  test("funnel traffic is funnel, whatever else it carries", () => {
    expect(caller(new Headers({ "tailscale-funnel-request": "?1", "tailscale-user-login": "op@github" }), trust).kind).toBe("funnel");
  });

  test("a login Serve wrote in RFC 2047 Q words is read as the name", () => {
    const t = { ...trust, login: "zoë@example.com" };
    expect(caller(new Headers({ "tailscale-user-login": "=?utf-8?q?zo=C3=AB@example.com?=" }), t).kind).toBe("operator");
  });

  test("the operator's own pages may use their identity; a website they visit may not", () => {
    const from = (origin: string) => caller(new Headers({ "tailscale-user-login": "op@github", origin }), trust).kind;
    expect(from("https://bob.tail.ts.net")).toBe("operator");
    expect(from("http://127.0.0.1:5173")).toBe("operator");
    expect(from("http://localhost:3000")).toBe("operator");
    expect(from("capacitor://localhost")).toBe("operator");
    expect(from("https://evil.example")).toBe("unknown");
    expect(from("null")).toBe("unknown");
    expect(from("http://100.81.1.81:3773")).toBe("unknown");
  });
});

describe("admit", () => {
  test("the operator needs no secret", async () => {
    expect(await admit(req({ "tailscale-user-login": "op@github" }), trust, no)).toBe(true);
  });

  test("anyone else needs the service's secret", async () => {
    expect(await admit(req({}), trust, no)).toBe(false);
    expect(await admit(req({}), trust, yes)).toBe(true);
    expect(await admit(req({ "tailscale-user-login": "friend@github" }), trust, async () => true)).toBe(true);
  });

  test("funnel traffic is refused even with the secret", async () => {
    expect(await admit(req({ "tailscale-funnel-request": "?1" }), trust, yes)).toBe(false);
  });
});
