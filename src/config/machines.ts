// The operator's other T3 servers. The home server's T3 knows them as its links. The pocket
// service beside it lists them and, for one the app has no session on, gets a one-time pairing
// credential from that machine over the link (T3's `peerLinks.pairClient`), which the app redeems
// there itself, as T3 Code's own client does. Nothing of ours runs on the other machine.
// Network goes through an injected fetch.
import { pair, parseOrigin, type PairResult } from "./pairing.ts";
import type { Origin } from "./session.ts";

/** A machine the home server links to, as the pocket service reports it. */
export interface LinkedMachine {
  /** T3's environment id. */
  readonly id: string;
  readonly label: string;
  /** Where the home server reaches it, tried in order. */
  readonly urls: readonly string[];
  /** When the home server last reached it, ISO, or null. */
  readonly lastReachedAt: string | null;
}

/** Why a machine gives the app no session. Each needs the operator once; the phone says what. */
export type Refusal =
  /** The home server's link to it is below full access, so it may not pair a client there. */
  | "link_access"
  /** Its T3 is older than client pairing over a link. */
  | "version"
  /** It refused: linked environments are off there, or its policy forbids pairing. */
  | "refused"
  /** It took no credential, or turned the session away. */
  | "rejected"
  /** None of its addresses is in this build's network list (`app.json`). */
  | "not-listed";

export type Credential =
  | { readonly type: "credential"; readonly urls: readonly string[]; readonly credential: string }
  | { readonly type: "unsupported"; readonly reason: "link_access" | "version" | "refused" | "unreachable" };

/** What the app knows of one machine, for the phone page. */
export type MachineState =
  | { readonly kind: "connecting" }
  | { readonly kind: "connected" }
  /** Not reachable, which a laptop shut for the night is: no error. `since`: when it was last seen, if ever. */
  | { readonly kind: "asleep"; readonly since: number | null }
  | { readonly kind: "refused"; readonly why: Refusal };

export interface MachineView {
  readonly id: string;
  readonly label: string;
  readonly state: MachineState;
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const UNSUPPORTED = new Set(["link_access", "version", "refused", "unreachable"]);
const str = (v: unknown): v is string => typeof v === "string" && v.length > 0;

function decodeMachine(v: unknown): LinkedMachine | null {
  const m = v as Record<string, unknown> | null;
  if (!m || !str(m.id) || !str(m.label) || !Array.isArray(m.urls)) return null;
  return { id: m.id, label: m.label, urls: m.urls.filter(str), lastReachedAt: str(m.lastReachedAt) ? m.lastReachedAt : null };
}

export function decodeCredential(v: unknown): Credential | null {
  const c = v as Record<string, unknown> | null;
  if (c?.type === "credential" && str(c.credential) && Array.isArray(c.urls)) return { type: "credential", urls: c.urls.filter(str), credential: c.credential };
  if (c?.type === "unsupported" && typeof c.reason === "string" && UNSUPPORTED.has(c.reason)) return { type: "unsupported", reason: c.reason as Extract<Credential, { type: "unsupported" }>["reason"] };
  return null;
}

/**
 * The machines the home server links to, from its pocket service (`<origin>/t3ven/v1/machines`).
 * Null when the service does not vouch for the operator here (a session paired with a code) or
 * cannot answer: the app keeps the machines it has.
 */
export async function listMachines(origin: Origin, opts: { fetch: Fetch; timeoutMs?: number }): Promise<LinkedMachine[] | null> {
  try {
    const res = await opts.fetch(`${origin}/t3ven/v1/machines`, { method: "POST", signal: AbortSignal.timeout(opts.timeoutMs ?? 8000) });
    if (!res.ok) return null;
    const body = (await res.json()) as { machines?: unknown };
    return Array.isArray(body.machines) ? body.machines.flatMap((m) => decodeMachine(m) ?? []) : null;
  } catch {
    return null;
  }
}

export type MachinePairing = PairResult | { readonly ok: false; readonly refused: Refusal } | { readonly ok: false; readonly unreachable: true };

export interface RedeemOptions {
  fetch: Fetch;
  now: () => number;
  allowed: (origin: Origin) => boolean;
  clientLabel: string;
  /** What the session may do, no more than the credential grants. Default: the glasses' own. */
  scopes?: readonly string[];
}

/**
 * A session on machine `id`: a one-time credential from the home server's pocket service, redeemed
 * at the first of the machine's addresses this build may reach that answers.
 */
export async function pairMachine(origin: Origin, id: string, opts: RedeemOptions): Promise<MachinePairing> {
  let credential: Credential | null;
  try {
    const res = await opts.fetch(`${origin}/t3ven/v1/machines/pair?id=${encodeURIComponent(id)}`, { method: "POST", signal: AbortSignal.timeout(15_000) });
    credential = res.ok ? decodeCredential(await res.json()) : null;
  } catch {
    credential = null;
  }
  return redeemCredential(credential, opts);
}

/**
 * A session from a one-time credential the home T3 got over its link: redeemed at the first of the
 * machine's addresses that may be reached and answers. No credential: the machine is out of reach.
 */
export async function redeemCredential(credential: Credential | null, opts: RedeemOptions): Promise<MachinePairing> {
  if (!credential) return { ok: false, unreachable: true };
  if (credential.type === "unsupported") return credential.reason === "unreachable" ? { ok: false, unreachable: true } : { ok: false, refused: credential.reason };
  const origins = credential.urls.flatMap((u) => parseOrigin(u) ?? []);
  const reachable = origins.filter(opts.allowed);
  if (!reachable.length) return { ok: false, refused: origins.length ? "not-listed" : "rejected" };
  let last: MachinePairing = { ok: false, unreachable: true };
  for (const at of reachable) {
    last = await pair({ origin: at, code: credential.credential }, { fetch: opts.fetch, now: opts.now, clientLabel: opts.clientLabel, ...(opts.scopes && { scopes: opts.scopes }) });
    if (last.ok) return last;
    if ("error" in last && last.error.kind === "rejected") return { ok: false, refused: "rejected" };
  }
  return last;
}

const time = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
const date = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });

const WHY: Record<Refusal, string> = {
  link_access: "The link to it is not full access. Link it again at full access in T3 Code.",
  version: "Its T3 is too old to pair the glasses over a link. Update T3 there.",
  refused: "It refused: Linked environments is off there, or its policy forbids pairing.",
  rejected: "It turned the session away. The app asks again on the next check.",
  "not-listed": "Its address is not in this build's network list. Pocket reaches it.",
};

/** One line of the phone's Machines card: the state, and for a refusal, what to do once. */
export function machineLine(state: MachineState, now: number): { status: string; detail: string | null; tone: "ok" | "muted" | "bad" } {
  switch (state.kind) {
    case "connected":
      return { status: "Connected", detail: null, tone: "ok" };
    case "connecting":
      return { status: "Connecting", detail: null, tone: "muted" };
    case "asleep": {
      const since = state.since === null ? null : now - state.since < 86_400_000 ? time(state.since) : date(state.since);
      return { status: since ? `Asleep since ${since}` : "Asleep", detail: "Its cards come back when it wakes.", tone: "muted" };
    }
    case "refused":
      return { status: "Refused", detail: WHY[state.why], tone: "bad" };
  }
}
