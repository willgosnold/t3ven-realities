// Zero pairing: the pocket service hands a page that reaches it over the tailnet, from the
// operator's login, a T3 session with the app's scopes. The page keeps it in its own storage and
// asks again only when it has none, so one browser holds one session. Each is labelled with what
// asked and from which device, so `t3 auth session list` shows it and `revoke` ends it.
import { spawn, spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { SESSION_SCOPES } from "../src/config/pairing.ts";
import type { RefusalLog } from "./refused.ts";
import { caller, LOGIN_HEADER, type Trust } from "./trust.ts";

export interface Issued {
  readonly token: string;
  readonly sessionId: string;
  readonly expiresAt: string;
}

/** Makes a T3 session with this label. */
export type Issue = (label: string) => Promise<Issued>;

/** What the page gets: the session, and whom the tailnet vouched for. */
export interface Claimed extends Issued {
  readonly login: string;
  readonly label: string;
}

/**
 * A session as `scripts/services.sh` issues its own: `t3 auth session issue`, here for 30 days.
 * `T3_BIN` names the CLI where a service's PATH lacks it; the node it runs on sits beside it.
 */
export function t3Issue(ttl = "30d", bin = process.env.T3_BIN ?? "t3", scopes: readonly string[] = SESSION_SCOPES): Issue {
  return (label) =>
    new Promise((resolve, reject) => {
      const args = ["auth", "session", "issue", ...scopes.flatMap((s) => ["--scope", s]), "--ttl", ttl, "--label", label, "--json"];
      const env = bin.includes("/") ? { ...process.env, PATH: `${dirname(bin)}:${process.env.PATH ?? ""}` } : process.env;
      const child = spawn(bin, args, { stdio: ["ignore", "pipe", "ignore"], env });
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      child.on("error", reject);
      child.on("close", (code) => {
        try {
          const v = JSON.parse(out) as Record<string, unknown>;
          if (code !== 0 || typeof v.token !== "string" || typeof v.sessionId !== "string" || typeof v.expiresAt !== "string") throw new Error(`t3 exited ${code}`);
          resolve({ token: v.token, sessionId: v.sessionId, expiresAt: v.expiresAt });
        } catch (e) {
          reject(e instanceof Error ? e : new Error(String(e)));
        }
      });
    });
}

/** The tailnet's short name for the device at `ip`, such as `pixel-8-pro`, or null. */
export function tailnetDevice(ip: string): string | null {
  if (!/^[\d.:a-f]+$/i.test(ip)) return null;
  const run = spawnSync("tailscale", ["whois", "--json", ip], { encoding: "utf8", timeout: 3000 });
  try {
    const name = (JSON.parse(run.stdout) as { Node?: { ComputedName?: unknown } }).Node?.ComputedName;
    return typeof name === "string" && name ? name : null;
  } catch {
    return null;
  }
}

export interface SessionRouteOptions {
  readonly trust: Trust | null;
  readonly issue: Issue;
  /** Every label starts with it: `t3ven` on bob, `t3ven-test-...` while testing. */
  readonly labelPrefix: string;
  readonly device?: (ip: string) => string | null;
  readonly log?: (line: string) => void;
  /** Where a page refused with the operator's login is remembered, for the phone page to allow. */
  readonly refused?: RefusalLog;
}

const APPS = new Set(["pocket", "glasses"]);

/** POST `.../v1/session?for=pocket|glasses`. A simple request, so a page on another origin needs no preflight. */
export function sessionRoute(opts: SessionRouteOptions): (req: Request) => Promise<Response> {
  return async (req) => {
    const who = caller(req.headers, opts.trust);
    // Any page may read the answer: a session goes only to the operator's own pages, and a refusal holds nothing.
    const origin = req.headers.get("origin");
    const cors: Record<string, string> = origin ? { "access-control-allow-origin": origin, vary: "origin" } : {};
    const reply = (status: number, body: object) => Response.json(body, { status, headers: { ...cors, "cache-control": "no-store" } });
    if (req.method !== "POST") return reply(405, { error: "POST to claim a session" });
    if (who.kind === "funnel") return reply(403, { error: "this service is tailnet only" });
    if (who.kind !== "operator") {
      // An origin refused with a login is how the operator learns their own page's origin, for tailnet.json.
      if (origin && req.headers.has(LOGIN_HEADER)) opts.log?.(`session: refused a page from ${origin}; if it is yours, allow it on the phone page or add it to "origins" in tailnet.json`);
      opts.refused?.note(req.headers);
      return reply(401, { error: "not the operator on the tailnet: pair with a code" });
    }
    const app = new URL(req.url).searchParams.get("for") ?? "pocket";
    if (!APPS.has(app)) return reply(400, { error: "for= pocket or glasses" });
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
    const device = (opts.device ?? tailnetDevice)(ip);
    const label = [opts.labelPrefix, app, device].filter(Boolean).join("-");
    try {
      const issued = await opts.issue(label);
      opts.log?.(`session: issued ${label} (${issued.sessionId}) to ${who.login}`);
      const claimed: Claimed = { ...issued, login: who.login, label };
      return reply(200, claimed);
    } catch (e) {
      opts.log?.(`session: t3 could not issue ${label}: ${e instanceof Error ? e.message : String(e)}`);
      return reply(502, { error: "T3 did not issue a session" });
    }
  };
}
