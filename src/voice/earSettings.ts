// The ear's model settings, which live on the ear (ear/settings.ts) so every client sees the same
// ones: the correction pass's model and effort, and the engine that writes the final text. The
// phone page reads and writes them over HTTP, behind the ear's shared secret.
import type { Ear } from "../config/ear.ts";

export const CORRECTION_MODELS = ["haiku", "sonnet", "opus", "off"] as const;
export type CorrectionModel = (typeof CORRECTION_MODELS)[number];
export const CORRECTION_EFFORTS = ["low", "medium", "high"] as const;
export type CorrectionEffort = (typeof CORRECTION_EFFORTS)[number];

export interface Correction {
  model: CorrectionModel;
  effort: CorrectionEffort;
}

/** What the ear runs before the operator picks. */
export const CORRECTION_DEFAULT: Correction = { model: "haiku", effort: "low" };

export interface EarSettings {
  correction: Correction;
  /** A revision later than this after the final is dropped. */
  cutoffMs: number;
  engine: {
    /** The engine writing finals now. */
    running: string;
    /** The engine the ear starts with next time. */
    next: string;
    /** Engines whose model is on disk, so a pick never starts a download. */
    installed: readonly string[];
  };
  /** The parts the ear runs with no setting, as the phone page names them. Empty from an older ear. */
  fixed: readonly FixedPart[];
}

export interface FixedPart {
  name: string;
  does: string;
}

const decodeFixed = (v: unknown): FixedPart[] =>
  (Array.isArray(v) ? v : []).filter((p): p is FixedPart => typeof p?.name === "string" && typeof p?.does === "string").map(({ name, does }) => ({ name, does }));

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => list.includes(v as T);

export function decodeCorrection(v: unknown): Correction | null {
  const { model, effort } = (v ?? {}) as Record<string, unknown>;
  return oneOf(CORRECTION_MODELS, model) && oneOf(CORRECTION_EFFORTS, effort) ? { model, effort } : null;
}

export function decodeEarSettings(v: unknown): EarSettings | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  const correction = decodeCorrection(o.correction);
  const e = (o.engine ?? {}) as Record<string, unknown>;
  const installed = Array.isArray(e.installed) ? e.installed.filter((x): x is string => typeof x === "string") : null;
  if (!correction || typeof o.cutoffMs !== "number" || typeof e.running !== "string" || typeof e.next !== "string" || !installed) return null;
  return { correction, cutoffMs: o.cutoffMs, engine: { running: e.running, next: e.next, installed }, fixed: decodeFixed(o.fixed) };
}

/** The ear's HTTP address for its settings, from its WebSocket address. */
export const earSettingsUrl = (ear: Ear): string => `${ear.url.replace(/^ws/, "http").replace(/\/+$/, "")}/settings`;

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

async function call(ear: Ear, fetchFn: Fetch, init?: RequestInit): Promise<EarSettings> {
  const res = await fetchFn(earSettingsUrl(ear), {
    ...init,
    headers: { authorization: `Bearer ${ear.secret}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`the ear answered ${res.status}`);
  const s = decodeEarSettings(await res.json().catch(() => null));
  if (!s) throw new Error("this ear has no settings: it is older than this app");
  return s;
}

export const readEarSettings = (ear: Ear, fetchFn: Fetch = fetch) => call(ear, fetchFn);

export const writeEarSettings = (ear: Ear, change: { correction?: Correction; engine?: string }, fetchFn: Fetch = fetch) =>
  call(ear, fetchFn, { method: "PUT", body: JSON.stringify(change) });
