// The operator's rule (AGENTS.md): the tailnet is the trust boundary. Every service on bob listens
// on 127.0.0.1 and is reached through Tailscale Serve, which strips any incoming Tailscale-* identity
// headers, then adds Tailscale-User-Login for an untagged node and Tailscale-Funnel-Request for
// Funnel traffic (ipn/ipnlocal/serve.go, addTailscaleIdentityHeaders, v1.104.6). So the login
// header from the operator's own login is the credential, and a service's secret is the fallback.
// A local process on bob can forge the header; bob is the operator's machine, so that is accepted.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const LOGIN_HEADER = "tailscale-user-login";
export const FUNNEL_HEADER = "tailscale-funnel-request";

/** Whom the services trust without a secret: one login, and the pages that may ask for it. */
export interface Trust {
  readonly login: string;
  /**
   * Browser origins, beyond local ones, whose pages may use the operator's tailnet identity. From
   * `liveTrust`, read again whenever tailnet.json changes, so an allowed origin needs no restart.
   */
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

/**
 * The page's origin when the operator's own login came from a page they have not allowed: the one
 * refusal the operator can fix, by allowing the origin. Null for any other caller.
 */
export function refusedOrigin(headers: Headers, trust: Trust | null): string | null {
  const login = headers.get(LOGIN_HEADER);
  const origin = headers.get("origin");
  if (!trust || !login || origin === null || headers.has(FUNNEL_HEADER) || decodeQ(login) !== trust.login) return null;
  return pageMayAsk(origin, trust) ? null : origin;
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

const fileOrigins = (file: string): string[] => {
  try {
    const v = (JSON.parse(readFileSync(file, "utf8")) as { origins?: unknown }).origins;
    return Array.isArray(v) ? v.filter((o): o is string => typeof o === "string") : [];
  } catch {
    return [];
  }
};

/** The operator, with `own` origins and those in `file`, read again whenever the file changes. */
export function liveTrust(login: string, own: readonly string[], file = trustFile()): Trust {
  let seen = "";
  let extra: string[] = [];
  return {
    login,
    get origins() {
      let now = "none";
      try {
        const st = statSync(file);
        now = `${st.ino}:${st.mtimeMs}:${st.size}`;
      } catch {}
      if (now !== seen) [seen, extra] = [now, fileOrigins(file)];
      return [...own, ...extra];
    },
  };
}

/** Adds `origin` to tailnet.json's `origins`, keeping all else in it: a private file, replaced whole. */
export function allowOrigin(origin: string, file = trustFile()): void {
  let v: Record<string, unknown> = {};
  try {
    v = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {}
  const origins = fileOrigins(file);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ ...v, origins: origins.includes(origin) ? origins : [...origins, origin] }, null, 2) + "\n", { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, file);
}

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
  if (file.login === "") {
    log(`tailnet: off in ${trustFile()}; secrets only`);
    return null;
  }
  if (!login) {
    log(`tailnet: no operator login (${self ? "this machine is tagged or has no owner" : "tailscale did not answer"}); secrets only. Set one in ${trustFile()}`);
    return null;
  }
  log(`tailnet: ${login} needs no secret through Tailscale Serve`);
  return liveTrust(login, own);
}
