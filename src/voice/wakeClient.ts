// The wake phrases live with the gateway on bob (gateway/wake.ts), under the paired server's
// HTTPS name at /t3po, as the ear sits at /ear. The glasses and pocket read them; the phone page
// writes them. Over the tailnet the gateway asks for no secret, so neither does this.
import type { Origin } from "../config/session.ts";
import { parseWakePhrases } from "./address.ts";

export const gatewayUrl = (origin: Origin): string => `${origin.replace(/\/+$/, "")}/t3po`;

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

async function call(base: string, fetchFn: Fetch, init?: RequestInit): Promise<string[]> {
  const res = await fetchFn(`${base}/v1/wake`, { ...init, headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(5000) });
  const body = (await res.json().catch(() => null)) as { phrases?: unknown; error?: unknown } | null;
  if (!res.ok) throw new Error(typeof body?.error === "string" ? body.error : `the gateway answered ${res.status}`);
  const parsed = parseWakePhrases(body?.phrases);
  if (!parsed.ok) throw new Error(`the gateway sent phrases that are not a list of phrases (${parsed.reason})`);
  return parsed.phrases;
}

export const readWake = (base: string, fetchFn: Fetch): Promise<string[]> => call(base, fetchFn);

/** Sets the whole list. Rejects with the gateway's reason when it refuses one. */
export const writeWake = (base: string, phrases: readonly string[], fetchFn: Fetch): Promise<string[]> =>
  call(base, fetchFn, { method: "PUT", body: JSON.stringify({ phrases }) });
