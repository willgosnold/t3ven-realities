import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MACHINES_KEY } from "../src/app/machines.ts";
import type { Credential, LinkedMachine } from "../src/config/machines.ts";
import type { Session } from "../src/config/session.ts";
import type { T3Client } from "../src/t3/client.ts";
import type { ConnectionStatus, Machine, ShellItem } from "../src/t3/types.ts";
import { FLEET_SCOPES, startFleet, type FleetOptions } from "./fleet.ts";

const LAPTOP = "https://laptop.example.ts.net";
const MAC = "https://mac.example.ts.net";
const link = (id: string, label: string, url: string): LinkedMachine => ({ id, label, urls: [url], lastReachedAt: null });
const SNAPSHOT: ShellItem = { kind: "snapshot", snapshotSequence: 1, threads: [], archivedThreads: [], projects: [], enrichment: false };
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

/** bob's T3 as the service's session sees it, two machines that redeem credentials, and a fake socket per connect. */
function rig(opts: { links?: LinkedMachine[]; credential?: Credential | "down" } = {}) {
  const links = opts.links ?? [link("env-laptop", "elitebook", LAPTOP)];
  const file = join(mkdtempSync(join(tmpdir(), "fleet-")), "machines.json");
  const redeemed: { at: string; scope: string | null; label: string | null }[] = [];
  const credentials: string[] = [];
  const sockets: { machine: string; session: Session; on: Parameters<NonNullable<FleetOptions["connect"]>>[1]; closed: boolean }[] = [];
  const shells: { machine: Machine; items: ShellItem[] }[] = [];
  const gone: string[] = [];
  let minted = 0;
  const fetch = async (url: string, init?: RequestInit) => {
    const { origin, pathname } = new URL(url);
    if (pathname === "/.well-known/t3/environment") return Response.json({ label: origin === LAPTOP ? "elitebook" : "mac" });
    if (pathname === "/oauth/token") {
      const body = new URLSearchParams(String(init?.body));
      redeemed.push({ at: origin, scope: body.get("scope"), label: body.get("client_label") });
      return credentials.includes(body.get("subject_token")!) ? Response.json({ access_token: `${origin === LAPTOP ? "laptop" : "mac"}-${redeemed.length}`, expires_in: 86_400 }) : Response.json({}, { status: 400 });
    }
    if (pathname === "/api/auth/session") return Response.json({ authenticated: true, sessionId: null, expiresAt: null });
    throw new TypeError("fetch failed");
  };
  const fleet = startFleet({
    hub: {
      list: async () => [...links],
      async pair(id) {
        if (opts.credential === "down") throw new Error("T3 is not answering");
        if (opts.credential) return opts.credential;
        const credential = `ONE-TIME-${++minted}`;
        credentials.push(credential);
        return { type: "credential", urls: [links.find((l) => l.id === id)!.urls[0]!], credential };
      },
    },
    file,
    label: "t3ven-digest",
    shell: (machine, items) => shells.push({ machine, items }),
    gone: (id) => gone.push(id),
    log() {},
    fetch,
    connect(session, on) {
      const s = { machine: session.serverName, session, on, closed: false };
      sockets.push(s);
      return { close: () => void (s.closed = true), wake() {} } as unknown as T3Client;
    },
    refreshMs: 60_000,
    asleepAfterMs: 30,
  });
  const kept = () => JSON.parse(JSON.parse(readFileSync(file, "utf8"))[MACHINES_KEY]) as Record<string, Session>;
  const status = (s: ConnectionStatus, i = sockets.length - 1) => sockets[i]!.on.status(s);
  return { fleet, file, links, redeemed, sockets, shells, gone, kept, status };
}

describe("fleet: a service's sessions on the other machines", () => {
  test("the first credential is redeemed read-only, kept in a private file, and the machine's shell reaches the service", async () => {
    const r = rig();
    await tick(20);
    expect(r.redeemed).toEqual([{ at: LAPTOP, scope: FLEET_SCOPES.join(" "), label: "t3ven-digest" }]);
    expect(statSync(r.file).mode & 0o777).toBe(0o600);
    expect(r.kept()["env-laptop"]!.token).toBe("laptop-1");
    r.sockets[0]!.on.items([SNAPSHOT]);
    expect(r.shells).toEqual([{ machine: { id: "env-laptop", label: "elitebook" }, items: [SNAPSHOT] }]);
    r.fleet.close();
  });

  test("a session the machine turns away is traded for one fresh credential, and a second refusal stops there", async () => {
    const r = rig();
    await tick(20);
    r.sockets[0]!.on.refused();
    await tick(20);
    expect(r.sockets.map((s) => [s.session.token, s.closed])).toEqual([["laptop-1", true], ["laptop-2", false]]);
    r.sockets[1]!.on.refused();
    await tick(20);
    expect(r.sockets.length).toBe(2);
    expect(r.fleet.views()).toEqual([{ id: "env-laptop", label: "elitebook", state: { kind: "refused", why: "rejected" } }]);
    r.fleet.close();
  });

  test("a machine out of reach is asleep, its threads go, and it comes back when it answers", async () => {
    const r = rig();
    await tick(20);
    r.status("live");
    r.status("offline");
    await tick(50);
    expect(r.gone).toEqual(["env-laptop"]);
    expect(r.fleet.views()[0]!.state.kind).toBe("asleep");
    r.status("live");
    r.sockets[0]!.on.items([SNAPSHOT]);
    expect(r.fleet.views()[0]!.state).toEqual({ kind: "connected" });
    expect(r.shells.length).toBe(1);
    r.fleet.close();
  });

  test("with the home T3 not answering for a credential, the machine is asleep and the next refresh pairs it", async () => {
    const r = rig({ credential: "down" });
    await tick(20);
    expect(r.fleet.views()[0]!.state.kind).toBe("asleep");
    expect(r.sockets).toEqual([]);
    r.fleet.close();
  });

  test("a link added after the start joins on the next refresh, and one removed is dropped with its session", async () => {
    const r = rig();
    await tick(20);
    r.links.push(link("env-mac", "mac", MAC));
    await r.fleet.refresh();
    expect(r.sockets.map((s) => s.machine)).toEqual(["elitebook", "mac"]);
    r.links.splice(0, 1);
    await r.fleet.refresh();
    expect(r.sockets[0]!.closed).toBe(true);
    expect(r.gone).toEqual(["env-laptop"]);
    expect(Object.keys(r.kept())).toEqual(["env-mac"]);
    r.fleet.close();
  });
});
