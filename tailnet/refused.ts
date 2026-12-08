// The pages a service refused although they came with the operator's login: the Even app's page,
// whose origin nobody knows before the glasses arrive, is the one expected. Kept in memory with a
// count and the last time, so the phone page can show them and allow one with a tap, which adds
// it to tailnet.json. Every service reads that file again when it changes, so nothing restarts.
//
//   GET  .../v1/refused                  the list. Anyone on the tailnet: a refused page reads it to report itself.
//   POST .../v1/refused?allow=<origin>   allows one. Only a request the shared check admits.
import { admit, allowOrigin, LOGIN_HEADER, refusedOrigin, trustFile, type Trust } from "./trust.ts";

export interface Refusal {
  readonly origin: string;
  readonly count: number;
  /** Epoch ms of the latest refusal. */
  readonly lastAt: number;
}

export interface RefusalLog {
  /** Remembers the request if it was refused only for its page's origin. */
  note(headers: Headers): void;
  /** `GET` and `POST` on `.../v1/refused`. */
  route(req: Request): Promise<Response>;
}

export interface RefusalOptions {
  readonly trust: Trust | null;
  /** The tailnet.json an allowed origin is written to. */
  readonly file?: string;
  readonly now?: () => number;
  readonly log?: (line: string) => void;
}

/** Never allowed: every sandboxed page and local file shares it. */
const SHARED_ORIGIN = "null";

export function refusalLog(opts: RefusalOptions): RefusalLog {
  const seen = new Map<string, Refusal>();
  const now = opts.now ?? Date.now;
  /** Those still refused: an origin allowed since, here or by another service, drops out. */
  const current = () => {
    const trust = opts.trust;
    return trust ? [...seen.values()].filter((r) => refusedOrigin(new Headers({ [LOGIN_HEADER]: trust.login, origin: r.origin }), trust) !== null) : [];
  };

  return {
    note(headers) {
      const origin = refusedOrigin(headers, opts.trust);
      if (origin === null) return;
      seen.set(origin, { origin, count: (seen.get(origin)?.count ?? 0) + 1, lastAt: now() });
    },
    async route(req) {
      const origin = req.headers.get("origin");
      const reply = (status: number, body: object) =>
        Response.json(body, { status, headers: { "access-control-allow-origin": origin ?? "*", vary: "origin", "cache-control": "no-store" } });
      if (req.method === "GET") return reply(200, { refused: current() });
      if (req.method !== "POST") return reply(405, { error: "GET the list, or POST ?allow=<origin>" });
      if (!(await admit(req, opts.trust, () => false))) return reply(401, { error: "only your own page over the tailnet may allow a page" });
      const allow = new URL(req.url).searchParams.get("allow") ?? "";
      if (allow === SHARED_ORIGIN) return reply(400, { error: "the null origin is every sandboxed page's: pair this one with a code" });
      if (!current().some((r) => r.origin === allow)) return reply(404, { error: `this service has not refused ${allow || "that origin"}` });
      allowOrigin(allow, opts.file ?? trustFile());
      seen.delete(allow);
      opts.log?.(`tailnet: allowed ${allow} in ${opts.file ?? trustFile()}`);
      return reply(200, { refused: current() });
    },
  };
}
