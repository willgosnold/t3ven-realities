// Pairing with a T3 server: claim a session over the tailnet, or read what the operator pasted and
// trade the one-time code for one, and ask the server whether a stored session still works.
// Network goes through an injected fetch.
import type { Origin, Session } from "./session.ts";

/** Origins this build may reach: bob's, then each other machine's (docs/MACHINES.md). Kept equal to app.json's network whitelist by a test. */
export const ALLOWED_ORIGINS: readonly string[] = ["https://bob.tail3b824a.ts.net", "http://100.81.1.81:3773", "https://elitebook.tail3b824a.ts.net"];

/** Where the app looks for T3 first: bob's tailnet name, where its pocket service vouches for the operator. */
export const TAILNET_ORIGIN = ALLOWED_ORIGINS[0] as Origin;

/** Scopes the glasses need: read threads, answer and message them. Nothing else. */
export const SESSION_SCOPES = ["orchestration:read", "orchestration:operate"] as const;

export interface PairingRequest {
  readonly origin: Origin;
  readonly code: string;
}

export type ParseResult =
  | { readonly ok: true; readonly request: PairingRequest }
  | { readonly ok: false; readonly field: "address" | "code"; readonly reason: string };

export type PairError =
  | { readonly kind: "unreachable"; readonly origin: Origin; readonly allowed: boolean }
  | { readonly kind: "not-t3"; readonly origin: Origin }
  | { readonly kind: "rejected"; readonly origin: Origin }
  /** The address did not vouch for the operator over the tailnet: no pocket service there, or not their login. */
  | { readonly kind: "not-tailnet"; readonly origin: Origin }
  | { readonly kind: "server"; readonly origin: Origin; readonly status: number };

export type PairResult = { readonly ok: true; readonly session: Session } | { readonly ok: false; readonly error: PairError };

/** What the server says about a stored session right now. */
export type SessionCheck =
  | { readonly kind: "live"; readonly expiresAt: number | null }
  | { readonly kind: "dead"; readonly reason: "expired" | "revoked" }
  | { readonly kind: "unreachable" };

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const URL_PATTERN = /(?:t3code(?:-[a-z]+)?|https?|wss?):\/\/[^\s"'<>]+/gi;
const TOKEN_LINE = /(?:^|\n)\s*(?:token|code|credential)\s*[:=]\s*"?([A-Za-z0-9_-][A-Za-z0-9 _-]*[A-Za-z0-9_-])"?/i;
const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\d+\.\d+\.\d+\.\d+|\[[0-9a-f:]+\])(:\d+)?$/i;

/** Reduces an address to the origin the server answers on, or null if it is not one. */
export function parseOrigin(raw: string): Origin | null {
  const text = raw.trim().replace(/^\/+/, "").replace(/[).,;]+$/, "");
  if (!text) return null;
  const host = text.split(/[/?#]/, 1)[0] ?? "";
  const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `${LOCAL_HOST.test(host) ? "http" : "https"}://${text}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  const protocol = url.protocol === "ws:" ? "http:" : url.protocol === "wss:" ? "https:" : url.protocol;
  if ((protocol !== "http:" && protocol !== "https:") || !url.hostname) return null;
  return `${protocol}//${url.host}` as Origin;
}

/** A pairing link's origin and code: `/pair#token=`, `?token=`, hosted `?host=`, or a `t3code://` app link. */
function readLink(raw: string): PairingRequest | null {
  let url: URL;
  try {
    url = new URL(raw.replace(/[).,;]+$/, ""));
  } catch {
    return null;
  }
  if (/^t3code(-[a-z]+)?:$/i.test(url.protocol)) {
    const inner = url.searchParams.get("pairingUrl");
    return inner ? readLink(inner) : null;
  }
  const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
  const code = (hash.get("token") ?? url.searchParams.get("token") ?? "").trim();
  if (!code) return null;
  const origin = parseOrigin(url.searchParams.get("host") ?? url.origin);
  return origin ? { origin, code } : null;
}

const compactCode = (code: string) => code.replace(/\s+/g, "");

/**
 * Reads the form. Either field may hold a whole pairing link or everything `t3 pair` or
 * `t3 auth pairing create` printed; otherwise the address and code fields are read as typed.
 */
export function parsePairing(address: string, code: string): ParseResult {
  const text = `${address}\n${code}`;
  const urls = text.match(URL_PATTERN) ?? [];
  for (const candidate of urls) {
    const link = readLink(candidate);
    if (link) return { ok: true, request: { origin: link.origin, code: compactCode(link.code) } };
  }

  const pastedCode = compactCode(
    readJsonCredential(code) ?? readJsonCredential(address) ?? text.match(TOKEN_LINE)?.[1] ?? code,
  );
  const origin = urls.map(parseOrigin).find((o) => o !== null) ?? (address.includes("\n") ? null : parseOrigin(address));
  if (!origin) {
    const reason = address.trim() ? "That does not look like a server address." : "Enter your T3 server address.";
    return { ok: false, field: "address", reason };
  }
  if (!pastedCode) return { ok: false, field: "code", reason: "Enter the pairing code from t3 pair." };
  return { ok: true, request: { origin, code: pastedCode } };
}

function readJsonCredential(text: string): string | null {
  if (!text.trim().startsWith("{")) return null;
  try {
    const value = (JSON.parse(text) as { credential?: unknown }).credential;
    return typeof value === "string" && value.trim() ? compactCode(value) : null;
  } catch {
    return null;
  }
}

/** Trades a one-time pairing code for a bearer session on the server. */
export async function pair(
  request: PairingRequest,
  /** `scopes`: what the session may do, no more than the code grants. Default: the glasses' own. */
  opts: { fetch: Fetch; now: () => number; clientLabel?: string; scopes?: readonly string[] },
): Promise<PairResult> {
  const { origin } = request;
  const fail = (error: PairError): PairResult => ({ ok: false, error });
  const unreachable = () => fail({ kind: "unreachable", origin, allowed: ALLOWED_ORIGINS.includes(origin) });

  let serverName: string;
  try {
    const res = await opts.fetch(`${origin}/.well-known/t3/environment`);
    const label = res.ok ? ((await res.json().catch(() => null)) as { label?: unknown } | null)?.label : undefined;
    if (typeof label !== "string") return fail({ kind: "not-t3", origin });
    serverName = label;
  } catch {
    return unreachable();
  }

  let token: string;
  let expiresIn: number;
  try {
    const res = await opts.fetch(`${origin}/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
        subject_token: request.code,
        subject_token_type: "urn:t3:params:oauth:token-type:environment-bootstrap",
        requested_token_type: "urn:ietf:params:oauth:token-type:access_token",
        scope: (opts.scopes ?? SESSION_SCOPES).join(" "),
        client_label: opts.clientLabel ?? "T3ven glasses",
        client_device_type: "mobile",
      }).toString(),
    });
    if (res.status === 400 || res.status === 401 || res.status === 403) return fail({ kind: "rejected", origin });
    if (!res.ok) return fail({ kind: "server", origin, status: res.status });
    const body = (await res.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof body.access_token !== "string" || typeof body.expires_in !== "number") {
      return fail({ kind: "server", origin, status: res.status });
    }
    token = body.access_token;
    expiresIn = body.expires_in;
  } catch {
    return unreachable();
  }

  const pairedAt = opts.now();
  const read = await readSessionState(origin, token, opts.fetch).catch(() => null);
  const state = read === "unauthorized" ? null : read;
  return {
    ok: true,
    session: {
      source: "paired",
      origin,
      token,
      serverName,
      sessionId: state?.sessionId ?? null,
      expiresAt: state?.expiresAt ?? pairedAt + expiresIn * 1000,
      pairedAt,
    },
  };
}

/**
 * Asks the pocket service beside T3 (`<origin>/t3ven/v1/session`) for a session. It gives one only
 * to the operator's own login over the tailnet (tailnet/session.ts). A simple POST, so a page on
 * another origin sends no preflight.
 */
export async function claimSession(
  origin: Origin,
  opts: { fetch: Fetch; now: () => number; app: "pocket" | "glasses"; timeoutMs?: number },
): Promise<PairResult> {
  const fail = (error: PairError): PairResult => ({ ok: false, error });
  const signal = AbortSignal.timeout(opts.timeoutMs ?? 8000);
  let res: Response;
  try {
    res = await opts.fetch(`${origin}/t3ven/v1/session?for=${opts.app}`, { method: "POST", signal });
  } catch {
    return fail({ kind: "unreachable", origin, allowed: ALLOWED_ORIGINS.includes(origin) });
  }
  if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 405) return fail({ kind: "not-tailnet", origin });
  const body = (await res.json().catch(() => null)) as { token?: unknown; sessionId?: unknown; expiresAt?: unknown; login?: unknown } | null;
  const expiresAt = typeof body?.expiresAt === "string" ? Date.parse(body.expiresAt) : Number.NaN;
  if (!res.ok || typeof body?.token !== "string" || typeof body.login !== "string") return fail({ kind: "server", origin, status: res.status });
  const label = await opts
    .fetch(`${origin}/.well-known/t3/environment`, { signal })
    .then((r) => r.json() as Promise<{ label?: unknown }>)
    .then((v) => (typeof v.label === "string" ? v.label : null), () => null);
  return {
    ok: true,
    session: {
      source: "tailnet",
      origin,
      token: body.token,
      serverName: label ?? new URL(origin).hostname,
      sessionId: typeof body.sessionId === "string" ? body.sessionId : null,
      expiresAt: Number.isFinite(expiresAt) ? expiresAt : null,
      pairedAt: opts.now(),
      login: body.login,
    },
  };
}

interface SessionState {
  readonly authenticated: boolean;
  readonly sessionId: string | null;
  readonly expiresAt: number | null;
}

async function readSessionState(origin: Origin, token: string, fetch: Fetch): Promise<SessionState | "unauthorized"> {
  const res = await fetch(`${origin}/api/auth/session`, { headers: { authorization: `Bearer ${token}` } });
  if (res.status === 401 || res.status === 403) return "unauthorized";
  if (!res.ok) throw new Error(`session check answered ${res.status}`);
  const body = (await res.json()) as { authenticated?: unknown; sessionId?: unknown; expiresAt?: unknown };
  const expiresAt = typeof body.expiresAt === "string" ? Date.parse(body.expiresAt) : Number.NaN;
  return {
    authenticated: body.authenticated === true,
    sessionId: typeof body.sessionId === "string" ? body.sessionId : null,
    expiresAt: Number.isFinite(expiresAt) ? expiresAt : null,
  };
}

/** Asks the server whether a stored session still works. Any network failure is "unreachable". */
export async function checkSession(session: Session, opts: { fetch: Fetch; now: () => number }): Promise<SessionCheck> {
  let state: SessionState | "unauthorized";
  try {
    state = await readSessionState(session.origin, session.token, opts.fetch);
  } catch {
    return { kind: "unreachable" };
  }
  if (state !== "unauthorized" && state.authenticated) return { kind: "live", expiresAt: state.expiresAt };
  const expired = session.expiresAt !== null && session.expiresAt <= opts.now();
  return { kind: "dead", reason: expired ? "expired" : "revoked" };
}
