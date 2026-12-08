// The ear, the speech-to-text service. It sits under the T3 server's own HTTPS name at /ear, so
// the operator types an address only when theirs lives elsewhere. Stored next to the session.
import { ALLOWED_ORIGINS } from "./pairing.ts";
import type { Origin, Store } from "./session.ts";

/** What the voice code connects to. */
export interface Ear {
  readonly url: string;
  readonly secret: string;
}

/** What the operator entered. A null address means the default next to the paired server. */
export interface EarSetting {
  readonly address: string | null;
  readonly secret: string;
}

export type EarParse =
  | { readonly ok: true; readonly setting: EarSetting }
  | { readonly ok: false; readonly field: "address" | "secret"; readonly reason: string };

const KEY = "t3ven.ear.v1";

export const defaultEarUrl = (origin: Origin): string => `${origin.replace(/^http/, "ws")}/ear`;

/**
 * The ear to use with the server at `origin`: the operator's setting, else over the tailnet the
 * default beside the server with no secret (the ear knows the operator there), else null.
 */
export function earFor(setting: EarSetting | null, origin: Origin | null, tailnet = false): Ear | null {
  const url = setting?.address ?? (origin ? defaultEarUrl(origin) : null);
  if (!url) return null;
  if (setting) return { url, secret: setting.secret };
  return tailnet ? { url, secret: "" } : null;
}

/** Whether this build's app.json lets the Even app reach the ear at `url`. */
export function earAllowed(url: string): boolean {
  const http = url.replace(/^ws/, "http");
  try {
    return ALLOWED_ORIGINS.includes(new URL(http).origin);
  } catch {
    return false;
  }
}

/**
 * Reads the ear form. An empty address, or the default one, keeps the default. An empty secret
 * keeps the one already stored.
 */
export function parseEar(address: string, secret: string, origin: Origin, current: EarSetting | null): EarParse {
  const typed = address.trim().replace(/\/+$/, "");
  let url: string | null = null;
  if (typed && typed !== defaultEarUrl(origin)) {
    const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `wss://${typed}`;
    try {
      const parsed = new URL(withScheme);
      if (!/^(wss?|https?):$/.test(parsed.protocol) || !parsed.hostname) throw new Error("scheme");
      url = withScheme;
    } catch {
      return { ok: false, field: "address", reason: "That does not look like an address." };
    }
  }
  const key = secret.trim() || current?.secret || "";
  if (!key) return { ok: false, field: "secret", reason: "Enter the ear's shared secret." };
  return { ok: true, setting: { address: url, secret: key } };
}

export async function loadEar(store: Store): Promise<EarSetting | null> {
  const raw = await store.get(KEY).catch(() => null);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (typeof v.secret !== "string" || !v.secret) return null;
    return { address: typeof v.address === "string" && v.address ? v.address : null, secret: v.secret };
  } catch {
    return null;
  }
}

export async function saveEar(store: Store, setting: EarSetting | null): Promise<void> {
  await store.set(KEY, setting ? JSON.stringify(setting) : "");
}
