// Whether bob's services hold T3. The notifier, the digest and the gateway each answer
// GET .../v1/status, open to the tailnet and holding counts only, with their hold on T3. The phone
// page names each one that lost T3, or stopped answering, for longer than a restart takes: since
// when, and the one thing to do. `scripts/services.sh status` and `scripts/deploy.sh` read the
// same statuses.
import type { ConnectionStatus, T3Health, T3Problem } from "../t3/types.ts";

export type ServiceName = "notifier" | "digest" | "gateway";

export const SERVICES: readonly ServiceName[] = ["notifier", "digest", "gateway"];

/** What a service's status says of its hold on T3. */
export interface T3Status {
  t3: ConnectionStatus;
  /** How long since T3 was last found or lost, on the service's own clock. */
  t3ForMs: number;
  t3Problem: T3Problem | null;
}

export const t3Status = (h: T3Health): T3Status => ({ t3: h.status, t3ForMs: h.forMs, t3Problem: h.problem });

/** A restart of T3 or of a service takes seconds. Lost longer than this, it is not restarting. */
export const LOST_AFTER_MS = 30_000;

const PROBLEMS: readonly T3Problem["kind"][] = ["refused", "unreachable", "no-address"];
const STATUSES: readonly ConnectionStatus[] = ["connecting", "live", "offline"];

/** A status body, or null when it holds none. */
export function decodeT3Status(v: unknown): T3Status | null {
  const o = v as { t3?: unknown; t3ForMs?: unknown; t3Problem?: { kind?: unknown; detail?: unknown } | null } | null;
  if (!STATUSES.includes(o?.t3 as ConnectionStatus) || typeof o?.t3ForMs !== "number") return null;
  const p = o.t3Problem;
  const problem = p && PROBLEMS.includes(p.kind as T3Problem["kind"]) && typeof p.detail === "string" ? { kind: p.kind as T3Problem["kind"], detail: p.detail } : null;
  return { t3: o.t3 as ConnectionStatus, t3ForMs: o.t3ForMs, t3Problem: problem };
}

/** One read of a service: its status, or that nothing answered, or that the T3 machine has no such service (404). */
export type ServiceRead = { service: ServiceName; answer: T3Status | "silent" | "absent" };

/** A service as the page last read it. `since` is on this phone's clock. */
export interface ServiceView {
  service: ServiceName;
  kind: "holds" | "lost" | "silent";
  since: number;
  problem: T3Problem | null;
}

/** The views after a round of reads. A service silent again keeps the time it first went quiet. */
export function observe(before: readonly ServiceView[], reads: readonly ServiceRead[], now: number): ServiceView[] {
  return reads.flatMap(({ service, answer }): ServiceView[] => {
    if (answer === "absent") return [];
    if (answer === "silent") {
      const was = before.find((v) => v.service === service);
      return [{ service, kind: "silent", since: was?.kind === "silent" ? was.since : now, problem: null }];
    }
    return [{ service, kind: answer.t3 === "live" ? "holds" : "lost", since: now - answer.t3ForMs, problem: answer.t3Problem }];
  });
}

/** The services to name on the page: lost or silent for longer than a restart takes. */
export const troubled = (views: readonly ServiceView[], now: number): ServiceView[] => views.filter((v) => v.kind !== "holds" && now - v.since >= LOST_AFTER_MS);

const UNIT: Record<ServiceName, string> = { notifier: "t3ven-notify", digest: "t3ven-digest", gateway: "t3ven-gateway" };
const ENV: Record<ServiceName, string> = { notifier: "notify.env", digest: "digest.env", gateway: "gateway.env" };
export const SERVICE_TITLE: Record<ServiceName, string> = { notifier: "The notifier", digest: "The digest service", gateway: "The Android gateway" };
/** What the operator goes without while it is lost. */
export const SERVICE_LOSS: Record<ServiceName, string> = { notifier: "No notifications reach the glasses or the phone.", digest: "Cards show the start of each reply instead of its summary.", gateway: "T-3PO on Android cannot see or act on threads." };

/** What is wrong, and the one thing to do about it on the T3 machine, `server`. */
export function remedy(v: ServiceView, server: string): { why: string; todo: string } {
  const on = `On ${server}:`;
  if (v.kind === "silent") return { why: "It does not answer.", todo: `${on} systemctl --user restart ${UNIT[v.service]}. If it stops again, journalctl --user -u ${UNIT[v.service]} says why.` };
  switch (v.problem?.kind) {
    case "refused":
      return { why: "T3 turned its session away.", todo: `${on} delete ~/.config/t3ven/${ENV[v.service]}, then run scripts/services.sh install. It issues a new session.` };
    case "no-address":
      return { why: "T3 says nowhere that it is listening.", todo: `${on} start T3 Code (systemctl --user start t3code).` };
    case "unreachable":
      return { why: "Nothing answers at T3's address.", todo: `${on} check that T3 Code runs (systemctl --user status t3code).` };
    default:
      return { why: "It is still trying to reach T3.", todo: `${on} scripts/services.sh status shows why.` };
  }
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** Where each service's status is: beside T3 on its tailnet name, as Tailscale Serve mounts them, unless set elsewhere. */
export function statusUrls(origin: string, at: { digest?: string | null; gateway?: string | null } = {}): Record<ServiceName, string> {
  const base = origin.replace(/\/+$/, "");
  return {
    notifier: `${base}/even/v1/status`,
    digest: `${(at.digest ?? `${base}/digest`).replace(/\/+$/, "")}/v1/status`,
    gateway: `${(at.gateway ?? `${base}/t3po`).replace(/\/+$/, "")}/v1/status`,
  };
}

/** One read of every service. A 404 means the T3 machine runs no such service. */
export async function readServices(urls: Record<ServiceName, string>, fetchFn: Fetch = fetch): Promise<ServiceRead[]> {
  return Promise.all(
    SERVICES.map(async (service): Promise<ServiceRead> => {
      try {
        const res = await fetchFn(urls[service], { signal: AbortSignal.timeout(5000) });
        if (res.status === 404) return { service, answer: "absent" };
        return { service, answer: (res.ok && decodeT3Status(await res.json())) || "silent" };
      } catch {
        return { service, answer: "silent" };
      }
    }),
  );
}
