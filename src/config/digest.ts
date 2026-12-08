// Where the digest service is. It sits under the T3 server's own HTTPS name at /digest, as the ear
// sits at /ear, so the operator types an address only when theirs lives elsewhere. Stored next to
// the session. The service takes the session's own T3 token, so there is no secret to keep.
import type { Origin, Store } from "./session.ts";

const KEY = "t3ven.digest.v1";

export const defaultDigestUrl = (origin: Origin): string => `${origin.replace(/\/+$/, "")}/digest`;

/** The service's address: the operator's, else the default beside the paired server. */
export const digestUrl = (address: string | null, origin: Origin): string => address ?? defaultDigestUrl(origin);

/** Reads the address field. Empty, or the default, keeps the default (null). */
export function parseDigestAddress(typed: string, origin: Origin): { ok: true; address: string | null } | { ok: false; reason: string } {
  const t = typed.trim().replace(/\/+$/, "");
  if (!t || t === defaultDigestUrl(origin)) return { ok: true, address: null };
  const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(withScheme);
    if (!/^https?:$/.test(u.protocol) || !u.hostname) throw new Error("scheme");
    return { ok: true, address: withScheme };
  } catch {
    return { ok: false, reason: "That does not look like an address." };
  }
}

export async function loadDigestAddress(store: Store): Promise<string | null> {
  const raw = await store.get(KEY).catch(() => null);
  try {
    const v = raw ? (JSON.parse(raw) as { address?: unknown }) : null;
    return typeof v?.address === "string" && v.address ? v.address : null;
  } catch {
    return null;
  }
}

export async function saveDigestAddress(store: Store, address: string | null): Promise<void> {
  await store.set(KEY, address ? JSON.stringify({ address }) : "");
}
