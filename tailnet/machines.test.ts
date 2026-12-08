import { describe, expect, test } from "bun:test";
import type { Credential, LinkedMachine } from "../src/config/machines.ts";
import { machinesRoute, type Hub } from "./machines.ts";

const trust = { login: "op@github", origins: [] };
const LAPTOP: LinkedMachine = { id: "env-laptop", label: "elitebook", urls: ["https://elitebook.example.ts.net"], lastReachedAt: null };
const asked: string[] = [];
const hub: Hub = {
  async list() {
    asked.push("list");
    return [LAPTOP];
  },
  async pair(id): Promise<Credential> {
    asked.push(`pair ${id}`);
    return id === LAPTOP.id ? { type: "credential", urls: LAPTOP.urls, credential: "ONE-TIME" } : { type: "unsupported", reason: "link_access" };
  },
};
const route = machinesRoute({ trust, hub });
const post = (path: string, headers: Record<string, string> = { "tailscale-user-login": "op@github" }) =>
  route(new Request(`http://127.0.0.1/t3ven${path}`, { method: "POST", headers }), path.split("?")[0]!);

describe("machines route", () => {
  test("the operator over the tailnet gets the home T3's links", async () => {
    const res = await post("/v1/machines");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ machines: [LAPTOP] });
  });

  test("and a one-time credential for one, or why there is none", async () => {
    expect(await (await post("/v1/machines/pair?id=env-laptop")).json()).toEqual({ type: "credential", urls: LAPTOP.urls, credential: "ONE-TIME" });
    expect(await (await post("/v1/machines/pair?id=env-mac")).json()).toEqual({ type: "unsupported", reason: "link_access" });
  });

  test("anyone else gets nothing, and T3 is never asked", async () => {
    asked.length = 0;
    expect((await post("/v1/machines", {})).status).toBe(401);
    expect((await post("/v1/machines/pair?id=env-laptop", { "tailscale-user-login": "friend@github" })).status).toBe(401);
    expect((await post("/v1/machines", { "tailscale-funnel-request": "?1", "tailscale-user-login": "op@github" })).status).toBe(403);
    expect(asked).toEqual([]);
  });

  test("T3 not answering is a 502, not a crash", async () => {
    const down = machinesRoute({ trust, hub: { list: () => Promise.reject(new Error("offline")), pair: () => Promise.reject(new Error("offline")) } });
    const res = await down(new Request("http://127.0.0.1/t3ven/v1/machines", { method: "POST", headers: { "tailscale-user-login": "op@github" } }), "/v1/machines");
    expect(res.status).toBe(502);
  });
});
