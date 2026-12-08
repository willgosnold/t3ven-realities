// The pages bob refused although they came with the operator's login (tailnet/refused.ts), read
// from the two services that refuse them: pocket's session route, which pairs a page over the
// tailnet, and the notifier's poll, which gives the Even app its alerts. Both sit beside T3 on its
// address. Allowing one adds it to bob's tailnet.json, which every service reads again.
import type { Origin } from "./session.ts";

export type RefusingService = "pairing" | "alerts";

export interface Refused {
  origin: string;
  count: number;
  /** Epoch ms of the latest refusal. */
  lastAt: number;
  by: RefusingService[];
}

const PATHS: Record<RefusingService, string> = { pairing: "/t3ven/v1/refused", alerts: "/even/v1/refused" };

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const url = (origin: Origin, by: RefusingService) => `${origin.replace(/\/+$/, "")}${PATHS[by]}`;

async function list(origin: Origin, by: RefusingService, fetchFn: Fetch): Promise<Omit<Refused, "by">[]> {
  const res = await fetchFn(url(origin, by), { signal: AbortSignal.timeout(5000) });
  const v = res.ok ? ((await res.json()) as { refused?: unknown }).refused : null;
  return (Array.isArray(v) ? v : []).filter(
    (r): r is Omit<Refused, "by"> => typeof r?.origin === "string" && typeof r?.count === "number" && typeof r?.lastAt === "number",
  );
}

/** Every refused page, one per origin, newest first. A service that does not answer adds none. */
export async function readRefused(origin: Origin, fetchFn: Fetch = fetch): Promise<Refused[]> {
  const merged = new Map<string, Refused>();
  for (const by of Object.keys(PATHS) as RefusingService[]) {
    for (const r of await list(origin, by, fetchFn).catch(() => [])) {
      const had = merged.get(r.origin);
      merged.set(r.origin, had ? { ...had, count: had.count + r.count, lastAt: Math.max(had.lastAt, r.lastAt), by: [...had.by, by] } : { ...r, by: [by] });
    }
  }
  return [...merged.values()].sort((a, b) => b.lastAt - a.lastAt);
}

/** Allows the page through a service that refused it. Rejects when bob would not, as it does for a refused page. */
export async function allowRefused(origin: Origin, r: Refused, fetchFn: Fetch = fetch): Promise<void> {
  const res = await fetchFn(`${url(origin, r.by[0]!)}?allow=${encodeURIComponent(r.origin)}`, { method: "POST", signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`bob answered ${res.status}`);
}
