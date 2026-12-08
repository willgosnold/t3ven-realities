// The other machines' connections: one T3 client per machine the home server links to, each on a
// session of its own, which the home server's pocket service gets a credential for. Their shells
// go to the kernel tagged with the machine. A machine out of reach for a while is asleep: its
// cards leave until it answers again. The phone page shows each one's state.
import { listMachines, pairMachine, type LinkedMachine, type MachineState, type MachineView } from "../config/machines.ts";
import type { Origin, Session, Store } from "../config/session.ts";
import type { Msg } from "../hud/state.ts";
import type { T3Client } from "../t3/client.ts";
import type { ConnectionStatus, Machine, MachineId, ShellItem } from "../t3/types.ts";

export const MACHINES_KEY = "t3ven.machines.v1";

/** How long a machine may be out of reach before its cards leave: a blip keeps them. */
export const ASLEEP_AFTER_MS = 20_000;

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface MachinesDeps {
  /** Where the home server's pocket service answers. */
  hub: Origin;
  store: Store;
  fetch: Fetch;
  now(): number;
  /** Whether this build may reach an origin: the glasses' network list, anything in pocket. */
  allowed(origin: Origin): boolean;
  /** How the session is named in the machine's Connections list. */
  clientLabel: string;
  connect(session: Session, on: { status(s: ConnectionStatus): void; items(items: ShellItem[]): void; refused(): void }): T3Client;
  dispatch(msg: Msg): void;
  /** A machine's state changed, for the phone page. */
  changed(): void;
  log(line: string): void;
  asleepAfterMs?: number;
}

export interface Machines {
  /** Asks the home server for its links and converges on them: new ones connect, gone ones leave. */
  refresh(): Promise<void>;
  /** The machine's client while it is connected or reconnecting, else null. */
  client(id: MachineId): T3Client | null;
  views(): MachineView[];
  /** The page woke: every client checks its socket now. */
  wake(): void;
  /** Ends every connection. Their cards leave the deck. */
  close(): void;
}

interface Entry {
  link: LinkedMachine;
  state: MachineState;
  client: T3Client | null;
  /** When it last answered here, or the home server last reached it. */
  seenAt: number | null;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** A refused session was traded for a fresh one once already; a second refusal stops there. */
  repaired: boolean;
  busy: boolean;
}

export function createMachines(deps: MachinesDeps): Machines {
  const entries = new Map<MachineId, Entry>();
  let sessions: Record<string, Session> | null = null;
  let closed = false;
  const asleepAfter = deps.asleepAfterMs ?? ASLEEP_AFTER_MS;

  const machineOf = (e: Entry): Machine => ({ id: e.link.id, label: e.link.label });
  const set = (e: Entry, state: MachineState) => {
    if (JSON.stringify(e.state) === JSON.stringify(state)) return;
    e.state = state;
    deps.changed();
  };

  async function stored(): Promise<Record<string, Session>> {
    if (sessions) return sessions;
    try {
      const v = JSON.parse((await deps.store.get(MACHINES_KEY)) ?? "{}") as unknown;
      sessions = typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, Session>) : {};
    } catch {
      sessions = {};
    }
    return sessions;
  }
  async function keep(id: MachineId, session: Session | null) {
    const all = { ...(await stored()) };
    if (session) all[id] = session;
    else delete all[id];
    sessions = all;
    await deps.store.set(MACHINES_KEY, JSON.stringify(all)).catch((e) => deps.log(`could not keep the machines' sessions: ${String(e)}`));
  }

  /** Out of reach long enough: asleep, and its cards leave. */
  function asleep(e: Entry) {
    clearTimeout(e.timer);
    e.timer = undefined;
    if (e.state.kind === "refused") return;
    set(e, { kind: "asleep", since: e.seenAt });
    deps.dispatch({ type: "machine.gone", id: e.link.id });
  }
  const watch = (e: Entry) => (e.timer ??= setTimeout(() => asleep(e), asleepAfter));

  function drop(e: Entry) {
    clearTimeout(e.timer);
    e.timer = undefined;
    e.client?.close();
    e.client = null;
    deps.dispatch({ type: "machine.gone", id: e.link.id });
  }

  function connect(e: Entry, session: Session) {
    const client: T3Client = deps.connect(session, {
      status(s) {
        if (e.client !== client) return;
        if (s !== "live") return void watch(e);
        clearTimeout(e.timer);
        e.timer = undefined;
        e.seenAt = deps.now();
        set(e, { kind: "connected" });
      },
      items(items) {
        if (e.client === client) deps.dispatch({ type: "t3.shell", machine: machineOf(e), items });
      },
      refused() {
        if (e.client !== client) return;
        deps.log(`${e.link.label} refused its session`);
        drop(e);
        void keep(e.link.id, null).then(() => {
          if (e.repaired) return set(e, { kind: "refused", why: "rejected" });
          e.repaired = true;
          return attach(e);
        });
      },
    });
    e.client = client;
    watch(e);
  }

  /** Connects on the stored session, or on a new one from the home server's credential. */
  async function attach(e: Entry) {
    if (e.busy || e.client || closed) return;
    e.busy = true;
    try {
      const session = (await stored())[e.link.id] ?? (await pairOne(e));
      if (session && !closed && entries.get(e.link.id) === e) connect(e, session);
    } finally {
      e.busy = false;
    }
  }

  async function pairOne(e: Entry): Promise<Session | null> {
    const got = await pairMachine(deps.hub, e.link.id, { fetch: deps.fetch, now: deps.now, allowed: deps.allowed, clientLabel: deps.clientLabel });
    if (got.ok) {
      deps.log(`paired with ${e.link.label}`);
      await keep(e.link.id, got.session);
      return got.session;
    }
    if ("refused" in got) set(e, { kind: "refused", why: got.refused });
    else asleep(e);
    return null;
  }

  return {
    async refresh() {
      if (closed) return;
      const links = await listMachines(deps.hub, { fetch: deps.fetch });
      if (!links || closed) return;
      const ids = new Set(links.map((l) => l.id));
      for (const [id, e] of entries) {
        if (ids.has(id)) continue;
        drop(e);
        entries.delete(id);
        await keep(id, null);
        deps.changed();
      }
      for (const link of links) {
        const e = entries.get(link.id);
        const reached = link.lastReachedAt ? Date.parse(link.lastReachedAt) : Number.NaN;
        if (e) {
          e.link = link;
          if (e.state.kind === "refused") e.repaired = false;
          if (!e.client) await attach(e);
          continue;
        }
        const fresh: Entry = { link, state: { kind: "connecting" }, client: null, seenAt: Number.isFinite(reached) ? reached : null, timer: undefined, repaired: false, busy: false };
        entries.set(link.id, fresh);
        deps.changed();
        await attach(fresh);
      }
    },
    client: (id) => entries.get(id)?.client ?? null,
    views: () => [...entries.values()].map((e) => ({ id: e.link.id, label: e.link.label, state: e.state })),
    wake() {
      for (const e of entries.values()) e.client?.wake();
    },
    close() {
      closed = true;
      for (const e of entries.values()) drop(e);
      entries.clear();
      deps.changed();
    },
  };
}
