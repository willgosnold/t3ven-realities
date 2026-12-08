// The operator's rule (AGENTS.md): the tailnet is the trust boundary. Every service on bob listens
// on 127.0.0.1 and is reached through Tailscale Serve, which strips any incoming Tailscale-* identity
// headers, then adds Tailscale-User-Login for an untagged node and Tailscale-Funnel-Request for
// Funnel traffic (ipn/ipnlocal/serve.go, addTailscaleIdentityHeaders, v1.104.6). So the login
// header from the operator's own login is the credential, and a service's secret is the fallback.
// A local process on bob can forge the header; bob is the operator's machine, so that is accepted.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const LOGIN_HEADER = "tailscale-user-login";
export const FUNNEL_HEADER = "tailscale-funnel-request";

/** Whom the services trust without a secret: one login, and the pages that may ask for it. */
export interface Trust {
  readonly login: string;
  /** Browser origins, beyond local ones, whose pages may use the operator's tailnet identity. */
  readonly origins: readonly string[];
}

export type Caller = { readonly kind: "operator"; readonly login: string } | { readonly kind: "funnel" } | { readonly kind: "unknown" };

/** RFC 2047 "Q" words, which Serve uses for a login that is not ASCII. */
function decodeQ(value: string): string {
  const m = /^=\?utf-8\?q\?(.*)\?=$/i.exec(value);
  if (!m) return value;
  const bytes: number[] = [];
  for (let i = 0; i < m[1]!.length; i++) {
    const c = m[1]![i]!;
    if (c === "=" && /^[0-9a-f]{2}$/i.test(m[1]!.slice(i + 1, i + 3))) bytes.push(parseInt(m[1]!.slice(i + 1, (i += 2) + 1), 16));
    else bytes.push(c === "_" ? 32 : c.charCodeAt(0));
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

/**
 * Whether a page from `origin` may act with the identity of the browser it runs in. The operator's
 * browser is on the tailnet, so any website it opens could send a request that Serve stamps with
 * their login. Only their own pages may: bob's tailnet name and the configured origins, a page on
 * the device itself, and an app's own scheme. No Origin header means no browser page asked.
 */
function pageMayAsk(origin: string | null, trust: Trust): boolean {
  if (origin === null) return true;
  if (trust.origins.includes(origin)) return true;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return origin !== "null";
  return /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(url.hostname);
}

/** Who sent this request, as Tailscale Serve tells it. Funnel is never the operator. */
export function caller(headers: Headers, trust: Trust | null): Caller {
  if (headers.has(FUNNEL_HEADER)) return { kind: "funnel" };
  const login = headers.get(LOGIN_HEADER);
  if (!trust || !login || decodeQ(login) !== trust.login || !pageMayAsk(headers.get("origin"), trust)) return { kind: "unknown" };
  return { kind: "operator", login: trust.login };
}

/** The shared check: the operator over the tailnet, else the service's own secret. Funnel never. */
export async function admit(req: Request, trust: Trust | null, secretOk: () => boolean | Promise<boolean>): Promise<boolean> {
  const who = caller(req.headers, trust);
  if (who.kind === "funnel") return false;
  return who.kind === "operator" || (await secretOk());
}

/** The answer a service gives Funnel traffic, which should never reach it. */
export const funnelRefused = () => Response.json({ error: "this service is tailnet only" }, { status: 403 });

export const trustFile = (): string =>
  process.env.T3VEN_TAILNET_FILE ?? join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "t3ven", "tailnet.json");

interface Status {
  Self?: { UserID?: number; Tags?: string[]; DNSName?: string };
  User?: Record<string, { LoginName?: string }>;
}

/**
 * The operator: `login` and `origins` from the config file when it sets them, else the login
 * Tailscale reports for this machine and its own HTTPS name. A tagged machine has no owner login,
 * so it trusts nobody until the file names one. `{"login": ""}` turns the tailnet key off.
 */
export function loadTrust(log: (line: string) => void = console.log): Trust | null {
  let file: { login?: unknown; origins?: unknown } = {};
  if (existsSync(trustFile())) {
    try {
      file = JSON.parse(readFileSync(trustFile(), "utf8")) as typeof file;
    } catch (e) {
      log(`tailnet: ${trustFile()} is not JSON (${String(e)}); secrets only`);
      return null;
    }
  }
  let status: Status = {};
  const run = spawnSync("tailscale", ["status", "--json", "--self", "--peers=false"], { encoding: "utf8", timeout: 5000 });
  if (run.status === 0) {
    try {
      status = JSON.parse(run.stdout) as Status;
    } catch {}
  }
  const self = status.Self;
  const owner = self && !self.Tags?.length && self.UserID !== undefined ? status.User?.[String(self.UserID)]?.LoginName : undefined;
  const login = typeof file.login === "string" ? file.login : owner;
  const own = self?.DNSName ? [`https://${self.DNSName.replace(/\.$/, "")}`] : [];
  const extra = Array.isArray(file.origins) ? file.origins.filter((o): o is string => typeof o === "string") : [];
  if (file.login === "") {
    log(`tailnet: off in ${trustFile()}; secrets only`);
    return null;
  }
  if (!login) {
    log(`tailnet: no operator login (${self ? "this machine is tagged or has no owner" : "tailscale did not answer"}); secrets only. Set one in ${trustFile()}`);
    return null;
  }
  log(`tailnet: ${login} needs no secret through Tailscale Serve`);
  return { login, origins: [...own, ...extra] };
}
