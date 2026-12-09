import { describe, expect, test } from "bun:test";
import { listMachines, pairMachine } from "../config/machines.ts";
import type { Origin, Session } from "../config/session.ts";
import type { Msg } from "../hud/state.ts";
import type { T3Client } from "../t3/client.ts";
import type { ConnectionStatus, ShellItem } from "../t3/types.ts";
import { createMachines, MACHINES_KEY, type MachinesDeps } from "./machines.ts";

const BOB = "https://bob.example.ts.net" as Origin;
const LAPTOP = "https://laptop.example.ts.net" as Origin;
const LINK = { id: "env-laptop", label: "elitebook", urls: [LAPTOP], lastReachedAt: "2026-12-09T08:00:00.000Z" };
const SNAPSHOT: ShellItem = { kind: "snapshot", snapshotSequence: 1, threads: [], archivedThreads: [], projects: [], enrichment: false };
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

/** The home server's pocket service and one laptop, each answering as told; a fake socket per connect. */
function rig(opts: { links?: object[]; credential?: object; accepts?: string; stored?: Record<string, unknown> } = {}) {
  const store = new Map<string, string>(opts.stored ? [[MACHINES_KEY, JSON.stringify(opts.stored)]] : []);
  const msgs: Msg[] = [];
  const asked: string[] = [];
  const sockets: { session: Session; on: Parameters<MachinesDeps["connect"]>[1]; closed: boolean }[] = [];
  let now = Date.UTC(2026, 11, 9, 12);
  const fetch = async (url: string, init?: RequestInit) => {
    const path = url.split("?")[0]!;
    asked.push(path.replace(/^https:\/\/[^/]+/, (o) => (o === BOB ? "bob" : "laptop")));
    if (path === `${BOB}/t3ven/v1/machines`) return Response.json({ machines: opts.links ?? [LINK] });
    if (path === `${BOB}/t3ven/v1/machines/pair`) return Response.json(opts.credential ?? { type: "credential", urls: [LAPTOP], credential: "ONE-TIME" });
    if (path === `${LAPTOP}/.well-known/t3/environment`) return Response.json({ label: "elitebook" });
    if (path === `${LAPTOP}/oauth/token`)
      return new URLSearchParams(String(init?.body)).get("subject_token") === (opts.accepts ?? "ONE-TIME")
        ? Response.json({ access_token: `laptop-${sockets.length}`, expires_in: 86_400 })
        : Response.json({}, { status: 400 });
    if (path === `${LAPTOP}/api/auth/session`) return Response.json({ authenticated: true, sessionId: null, expiresAt: null });
    throw new TypeError("fetch failed");
  };
  const machines = createMachines({
    list: () => listMachines(BOB, { fetch }),
    pair: (id) => pairMachine(BOB, id, { fetch, now: () => now, allowed: () => true, clientLabel: "T3ven glasses" }),
    store: { get: async (k) => store.get(k) ?? null, set: async (k, v) => void store.set(k, v) },
    now: () => now,
    connect(session, on) {
      const s = { session, on, closed: false };
      sockets.push(s);
      return { close: () => void (s.closed = true), wake() {} } as unknown as T3Client;
    },
    dispatch: (m) => msgs.push(m),
    changed() {},
    log() {},
    asleepAfterMs: 30,
  });
  const state = () => machines.views().map((v) => v.state);
  const status = (s: ConnectionStatus) => sockets.at(-1)!.on.status(s);
  return { machines, msgs, asked, sockets, store, state, status, later: (ms: number) => (now += ms) };
}

describe("machines: connecting", () => {
  test("a linked machine with no session pairs once through the home server, keeps the session, and connects", async () => {
    const r = rig();
    await r.machines.refresh();
    expect(r.asked).toEqual(["bob/t3ven/v1/machines", "bob/t3ven/v1/machines/pair", "laptop/.well-known/t3/environment", "laptop/oauth/token", "laptop/api/auth/session"]);
    expect(r.sockets.map((s) => s.session.origin)).toEqual([LAPTOP]);
    expect(JSON.parse(r.store.get(MACHINES_KEY)!)["env-laptop"].token).toBe("laptop-0");
    expect(r.state()).toEqual([{ kind: "connecting" }]);
    r.status("live");
    expect(r.state()).toEqual([{ kind: "connected" }]);
  });

  test("its shell reaches the kernel tagged with the machine", async () => {
    const r = rig();
    await r.machines.refresh();
    r.sockets[0]!.on.items([SNAPSHOT]);
    expect(r.msgs).toEqual([{ type: "t3.shell", machine: { id: "env-laptop", label: "elitebook" }, items: [SNAPSHOT] }]);
  });

  test("a kept session at an address the link no longer lists pairs again", async () => {
    const kept = { source: "paired", origin: "https://old.example.ts.net", token: "kept", serverName: "elitebook", sessionId: null, expiresAt: null, pairedAt: 1 };
    const r = rig({ stored: { "env-laptop": kept } });
    await r.machines.refresh();
    expect(r.asked).toContain("bob/t3ven/v1/machines/pair");
    expect(r.sockets[0]!.session.origin).toBe(LAPTOP);
  });

  test("a kept session connects with no pairing", async () => {
    const kept = { source: "paired", origin: LAPTOP, token: "kept", serverName: "elitebook", sessionId: null, expiresAt: null, pairedAt: 1 };
    const r = rig({ stored: { "env-laptop": kept } });
    await r.machines.refresh();
    expect(r.asked).toEqual(["bob/t3ven/v1/machines"]);
    expect(r.sockets[0]!.session.token).toBe("kept");
  });
});

describe("machines: asleep", () => {
  test("out of reach past the grace, its cards leave and the phone says since when; back, it is connected", async () => {
    const r = rig();
    await r.machines.refresh();
    r.status("live");
    const seen = Date.UTC(2026, 11, 9, 12);
    r.later(60_000);
    r.status("offline");
    await tick(10);
    expect(r.msgs).toEqual([]);
    await tick(40);
    expect(r.msgs).toEqual([{ type: "machine.gone", id: "env-laptop" }]);
    expect(r.state()).toEqual([{ kind: "asleep", since: seen }]);
    r.status("live");
    expect(r.state()).toEqual([{ kind: "connected" }]);
  });

  test("a blip shorter than the grace keeps its cards", async () => {
    const r = rig();
    await r.machines.refresh();
    r.status("live");
    r.status("offline");
    await tick(10);
    r.status("live");
    await tick(40);
    expect(r.msgs).toEqual([]);
  });

  test("never reached since the app started: asleep since the home server last reached it", async () => {
    const r = rig({ credential: { type: "unsupported", reason: "unreachable" } });
    await r.machines.refresh();
    expect(r.state()).toEqual([{ kind: "asleep", since: Date.parse(LINK.lastReachedAt) }]);
    expect(r.sockets).toEqual([]);
  });
});

describe("machines: refused", () => {
  test("a link below full access is refused, with no socket", async () => {
    const r = rig({ credential: { type: "unsupported", reason: "link_access" } });
    await r.machines.refresh();
    expect(r.state()).toEqual([{ kind: "refused", why: "link_access" }]);
    expect(r.sockets).toEqual([]);
  });

  test("a session the machine turns away is traded for a new one once, then refused", async () => {
    const r = rig();
    await r.machines.refresh();
    r.sockets[0]!.on.refused();
    await tick();
    expect(r.sockets.length).toBe(2);
    expect(r.sockets[0]!.closed).toBe(true);
    expect(r.sockets[1]!.session.token).toBe("laptop-1");
    r.sockets[1]!.on.refused();
    await tick();
    expect(r.sockets.length).toBe(2);
    expect(r.state()).toEqual([{ kind: "refused", why: "rejected" }]);
  });
});

describe("machines: the list follows the links", () => {
  test("an unlinked machine leaves: its socket closes, its cards and its session go", async () => {
    const links = [LINK];
    const r = rig({ links });
    await r.machines.refresh();
    links.length = 0;
    await r.machines.refresh();
    expect(r.sockets[0]!.closed).toBe(true);
    expect(r.msgs).toContainEqual({ type: "machine.gone", id: "env-laptop" });
    expect(r.machines.views()).toEqual([]);
    expect(JSON.parse(r.store.get(MACHINES_KEY)!)).toEqual({});
  });

  test("close ends every socket and takes their cards", async () => {
    const r = rig();
    await r.machines.refresh();
    r.machines.close();
    expect(r.sockets[0]!.closed).toBe(true);
    expect(r.msgs).toEqual([{ type: "machine.gone", id: "env-laptop" }]);
    expect(r.machines.client("env-laptop")).toBeNull();
  });
});
