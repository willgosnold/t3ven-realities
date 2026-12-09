// The other machines, for a service on the home machine (the digest, the notifier): the same
// connections the app holds (src/app/machines.ts), made the same way. The service's own session on
// the home T3 lists its links and gets a one-time credential from a machine over its link (T3's
// peerLinks.pairClient), which the service redeems at that machine for a read-only session. The
// sessions live in a private file. A machine out of reach is asleep, not an error; a link added
// later is picked up on the next refresh, and one removed is dropped. See docs/MACHINES.md.
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createMachines, type Machines, type MachinesDeps } from "../src/app/machines.ts";
import { redeemCredential, type Credential } from "../src/config/machines.ts";
import type { Store } from "../src/config/session.ts";
import { connectT3, type OriginSource } from "../src/t3/client.ts";
import type { Machine, MachineId, ShellItem } from "../src/t3/types.ts";
import { t3Hub, type Hub } from "./machines.ts";

/**
 * The service's session on the home T3: `access:read` lists the links and `access:write` asks for
 * a credential (T3's own rule). The credential carries what this session holds of a client's
 * scopes, so it holds `orchestration:read` for the session it is redeemed for.
 */
export const FLEET_HUB_SCOPES = ["orchestration:read", "access:read", "access:write"] as const;

/** What a service's session on another machine may do: read threads, nothing else. */
export const FLEET_SCOPES = ["orchestration:read"] as const;

/** How often the service asks the home T3 for its links. A new link joins within this. */
export const FLEET_REFRESH_MS = 2 * 60_000;

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface FleetOptions {
  /** The home T3, asked with the service's own session (`FLEET_HUB_SCOPES`). */
  hub: Hub;
  /** Where the machines' sessions live, mode 0600. */
  file: string;
  /** How each machine's Connections list names the service's session, such as `t3ven-digest`. */
  label: string;
  /**
   * What the session on each machine may do. Absent: read only (`FLEET_SCOPES`). The gateway acts
   * on threads, so it asks for more, and its hub session must hold it too.
   */
  scopes?: readonly string[];
  /** A machine's shell items, as its server streams them. */
  shell(machine: Machine, items: ShellItem[]): void;
  /** A machine went to sleep or was unlinked: forget its threads until its next shell. */
  gone(id: MachineId): void;
  log(line: string): void;
  fetch?: Fetch;
  now?(): number;
  connect?: MachinesDeps["connect"];
  refreshMs?: number;
  asleepAfterMs?: number;
}

export interface Fleet {
  /** The machine's client while it is connected or reconnecting, else null. */
  client(id: MachineId): ReturnType<Machines["client"]>;
  views: Machines["views"];
  /** Asks the home T3 for its links now. The fleet also does every `refreshMs`. */
  refresh(): Promise<void>;
  close(): void;
}

/** A private JSON file as a store: replaced whole, mode 0600, in a 0700 folder. */
export function fileStore(file: string): Store {
  const read = (): Record<string, string> => {
    try {
      return JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
    } catch {
      return {};
    }
  };
  return {
    get: async (key) => read()[key] ?? null,
    async set(key, value) {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      const tmp = `${file}.tmp`;
      writeFileSync(tmp, JSON.stringify({ ...read(), [key]: value }) + "\n", { mode: 0o600 });
      chmodSync(tmp, 0o600);
      renameSync(tmp, file);
    },
  };
}

/** The home T3 asked with a token the service already holds: `scripts/services.sh` issues it once. */
export function tokenHub(origin: OriginSource, token: string, log: (line: string) => void): Hub {
  return t3Hub({ origin, issue: async () => ({ token, sessionId: "", expiresAt: "" }), log });
}

export function startFleet(opts: FleetOptions): Fleet {
  const fetchFn: Fetch = opts.fetch ?? ((input, init) => fetch(input, init));
  const now = opts.now ?? Date.now;
  const machines = createMachines({
    list: () => opts.hub.list().catch((e) => (opts.log(`machines: the home T3 did not list its links: ${String(e)}`), null)),
    async pair(id) {
      const credential = await opts.hub.pair(id).catch((e): Credential | null => (opts.log(`machines: no credential for ${id}: ${String(e)}`), null));
      return redeemCredential(credential, { fetch: fetchFn, now, allowed: () => true, clientLabel: opts.label, scopes: opts.scopes ?? FLEET_SCOPES });
    },
    store: fileStore(opts.file),
    now,
    connect: opts.connect ?? ((s, on) => connectT3({ origin: s.origin, token: s.token, onStatus: on.status, onShellItems: on.items, onRefused: on.refused })),
    dispatch(msg) {
      if (msg.type === "t3.shell" && msg.machine) opts.shell(msg.machine, msg.items);
      else if (msg.type === "machine.gone") opts.gone(msg.id);
    },
    changed() {},
    log: (line) => opts.log(`machines: ${line}`),
    ...(opts.asleepAfterMs !== undefined && { asleepAfterMs: opts.asleepAfterMs }),
  });
  const refresh = () => machines.refresh().catch((e) => opts.log(`machines: refresh failed: ${String(e)}`));
  void refresh();
  const timer = setInterval(() => void refresh(), opts.refreshMs ?? FLEET_REFRESH_MS);
  return {
    client: (id) => machines.client(id),
    views: () => machines.views(),
    refresh,
    close() {
      clearInterval(timer);
      machines.close();
    },
  };
}
