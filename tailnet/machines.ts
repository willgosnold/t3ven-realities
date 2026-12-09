// The operator's other machines, for the app: POST .../v1/machines lists the T3 servers the home
// T3 links to, and POST .../v1/machines/pair?id= gets a one-time pairing credential from one of
// them over its link (T3's peerLinks.pairClient). The app redeems the credential at the machine
// itself, so the machine needs nothing of ours, only the home T3's full-access link to it.
// Only the operator over the tailnet gets an answer, as for a session (./session.ts).
import { SESSION_SCOPES } from "../src/config/pairing.ts";
import { decodeCredential, type Credential, type LinkedMachine } from "../src/config/machines.ts";
import { connectT3, type OriginSource, type T3Client } from "../src/t3/client.ts";
import type { Issue } from "./session.ts";
import { caller, type Trust } from "./trust.ts";

/** What the route asks of the home T3. */
export interface Hub {
  list(): Promise<LinkedMachine[]>;
  pair(id: string): Promise<Credential>;
}

export interface MachinesRouteOptions {
  readonly trust: Trust | null;
  readonly hub: Hub;
  readonly log?: (line: string) => void;
}

/** Answers `/v1/machines` and `/v1/machines/pair`; `route` is the path with the mount taken off. */
export function machinesRoute(opts: MachinesRouteOptions): (req: Request, route: string) => Promise<Response> {
  return async (req, route) => {
    const origin = req.headers.get("origin");
    const cors: Record<string, string> = origin ? { "access-control-allow-origin": origin, vary: "origin" } : {};
    const reply = (status: number, body: object) => Response.json(body, { status, headers: { ...cors, "cache-control": "no-store" } });
    if (req.method !== "POST") return reply(405, { error: "POST" });
    const who = caller(req.headers, opts.trust);
    if (who.kind === "funnel") return reply(403, { error: "this service is tailnet only" });
    if (who.kind !== "operator") return reply(401, { error: "not the operator on the tailnet" });
    try {
      if (route === "/v1/machines") {
        const machines = await opts.hub.list();
        return reply(200, { machines });
      }
      const id = new URL(req.url).searchParams.get("id");
      if (route !== "/v1/machines/pair" || !id) return reply(404, { error: "no such route" });
      const credential = await opts.hub.pair(id);
      opts.log?.(`machines: ${credential.type === "credential" ? "a credential" : `no credential (${credential.reason})`} for ${id}`);
      return reply(200, credential);
    } catch (e) {
      opts.log?.(`machines: T3 did not answer: ${e instanceof Error ? e.message : String(e)}`);
      return reply(502, { error: "T3 did not answer" });
    }
  };
}

/** Listing links needs `access:read`; pairing a client needs `access:write`. The credential carries only the orchestration scopes. */
export const HUB_SCOPES = [...SESSION_SCOPES, "access:read", "access:write"] as const;

const LIVE_MS = 8000;

function decodeLinks(value: unknown): LinkedMachine[] {
  const links = (value as { links?: unknown } | null)?.links;
  if (!Array.isArray(links)) throw new Error("T3 sent no links");
  return links.flatMap((l: Record<string, unknown>) =>
    typeof l?.environmentId === "string" && typeof l.label === "string" && Array.isArray(l.urls) && l.status !== "expired"
      ? [{ id: l.environmentId, label: l.label, urls: l.urls.filter((u): u is string => typeof u === "string"), lastReachedAt: typeof l.lastReachedAt === "string" ? l.lastReachedAt : null }]
      : [],
  );
}

/**
 * The home T3, asked over its own socket with a session of the service's own (`HUB_SCOPES`), made
 * on first use and made again when T3 turns it away.
 */
export function t3Hub(opts: { origin: OriginSource; issue: Issue; log?: (line: string) => void }): Hub {
  let client: T3Client | null = null;
  let live: Promise<void> | null = null;

  async function connected(): Promise<T3Client> {
    if (client && live) {
      await live;
      return client;
    }
    const { token } = await opts.issue("t3ven-machines");
    let ready: () => void = () => {};
    live = new Promise<void>((resolve) => (ready = resolve));
    const c: T3Client = connectT3({
      origin: opts.origin,
      token,
      onStatus: (s) => s === "live" && ready(),
      onRefused() {
        opts.log?.("machines: T3 refused the service's session; making another");
        c.close();
        if (client === c) client = live = null;
      },
    });
    client = c;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("T3 is not answering")), LIVE_MS)));
    try {
      await Promise.race([live, timeout]);
    } catch (e) {
      c.close();
      if (client === c) client = live = null;
      throw e;
    } finally {
      clearTimeout(timer);
    }
    return c;
  }

  return {
    async list() {
      return decodeLinks(await (await connected()).request("peerLinks.list", {}));
    },
    async pair(id) {
      const credential = decodeCredential(await (await connected()).request("peerLinks.pairClient", { environmentId: id }));
      if (!credential) throw new Error("T3 sent no credential");
      return credential;
    },
  };
}
