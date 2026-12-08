// The session the app holds with one T3 server, and where it lives between launches.

/** `http(s)://host[:port]` with nothing after it. Made only by `parseOrigin`. */
export type Origin = string & { readonly __brand: "Origin" };

export interface Session {
  /**
   * "paired" came from a code on the phone page. "tailnet" came from bob's pocket service, which
   * vouched for the operator over the tailnet, so the app gets another when it ends. "dev" came
   * from .env.local and is never stored.
   */
  readonly source: "paired" | "tailnet" | "dev";
  /** The tailnet login a "tailnet" session was issued to. */
  readonly login?: string;
  readonly origin: Origin;
  readonly token: string;
  readonly serverName: string;
  readonly sessionId: string | null;
  /** Epoch ms. Bearer sessions do not renew, so this is when the operator must pair again. */
  readonly expiresAt: number | null;
  readonly pairedAt: number | null;
}

/** Key-value storage. The Even app's bridge storage inside the app, browser storage elsewhere. */
export interface Store {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

const KEY = "t3ven.session.v1";
const DAY_MS = 24 * 60 * 60 * 1000;
/** How early the phone page starts asking the operator to pair again. */
export const RENEW_WARNING_MS = 3 * DAY_MS;

interface BridgeStorage {
  setLocalStorage(key: string, value: string): Promise<boolean>;
  getLocalStorage(key: string): Promise<string>;
}

/** The Even app's own storage. It has no delete, so an empty string means nothing is stored. */
export function bridgeStore(bridge: BridgeStorage): Store {
  return {
    get: async (key) => (await bridge.getLocalStorage(key)) || null,
    set: async (key, value) => {
      if (!(await bridge.setLocalStorage(key, value))) throw new Error("the Even app did not save the session");
    },
  };
}

/** Browser storage, or memory when the page has none (private mode, blocked site data). */
export function browserStore(storage: Storage | undefined = globalThis.localStorage): Store {
  const memory = new Map<string, string>();
  return {
    get: async (key) => {
      try {
        if (storage) return storage.getItem(key) || null;
      } catch {}
      return memory.get(key) ?? null;
    },
    set: async (key, value) => {
      memory.set(key, value);
      try {
        storage?.setItem(key, value);
      } catch {}
    },
  };
}

/**
 * Bridge storage when the Even app answers, browser storage when it does not. A bridge that
 * throws or hangs (a plain browser, an old host) must not leave the operator unable to pair.
 */
export async function pickStore(bridge: BridgeStorage | null, timeoutMs = 1500): Promise<Store> {
  if (!bridge) return browserStore();
  const probe = bridge.getLocalStorage(KEY).then(
    () => true,
    () => false,
  );
  const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs));
  return (await Promise.race([probe, timeout])) ? bridgeStore(bridge) : browserStore();
}

/**
 * The dev fallback: `VITE_T3_ORIGIN` and `VITE_T3_TOKEN` from .env.local, used only when nothing
 * is stored. Pass it only under `import.meta.env.DEV`, so a production build carries no token.
 */
export interface DevEnv {
  readonly origin?: string | undefined;
  readonly token?: string | undefined;
  /** `VITE_EAR_URL` and `VITE_EAR_SECRET`, used while the phone has no ear set up. */
  readonly ear?: { readonly url: string; readonly secret: string } | undefined;
  /** `VITE_DIGEST_URL`, used while the phone has no digest address of its own. */
  readonly digest?: string | undefined;
  /** `VITE_GATEWAY_URL`: the gateway, where the wake phrases live, when it is not at the server's /t3po. */
  readonly gateway?: string | undefined;
}

/** The stored session, else the dev session from .env.local, else null. */
export async function loadSession(store: Store, dev: DevEnv = {}): Promise<Session | null> {
  const raw = await store.get(KEY).catch(() => null);
  const stored = raw ? decodeSession(raw) : null;
  if (stored) return stored;
  if (!dev.origin || !dev.token) return null;
  return {
    source: "dev",
    origin: dev.origin.replace(/\/+$/, "") as Origin,
    token: dev.token,
    serverName: new URL(dev.origin).hostname,
    sessionId: null,
    expiresAt: null,
    pairedAt: null,
  };
}

export async function saveSession(store: Store, session: Session): Promise<void> {
  if (session.source !== "dev") await store.set(KEY, JSON.stringify(session));
}

/** Drops the stored session. The server keeps it until it expires or the operator revokes it there. */
export async function forgetSession(store: Store): Promise<void> {
  await store.set(KEY, "");
}

function decodeSession(raw: string): Session | null {
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  const str = (x: unknown) => (typeof x === "string" && x ? x : null);
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const origin = str(v.origin);
  const token = str(v.token);
  if ((v.source !== "paired" && v.source !== "tailnet") || !origin || !/^https?:\/\/[^/]+$/.test(origin) || !token) return null;
  const login = str(v.login);
  return {
    source: v.source,
    origin: origin as Origin,
    token,
    serverName: str(v.serverName) ?? new URL(origin).hostname,
    sessionId: str(v.sessionId),
    expiresAt: num(v.expiresAt),
    pairedAt: num(v.pairedAt),
    ...(v.source === "tailnet" && login ? { login } : {}),
  };
}

/** Where a session stands on the clock alone. The server can still end it sooner (`checkSession`). */
export function sessionClock(session: Session, now: number): "ok" | "ending" | "expired" {
  if (session.expiresAt === null) return "ok";
  if (session.expiresAt <= now) return "expired";
  return session.expiresAt - now <= RENEW_WARNING_MS ? "ending" : "ok";
}
