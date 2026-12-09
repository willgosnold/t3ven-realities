// How often the ear's correction arrives in time, as GET .../v1/corrections reports it
// (ear/corrections.ts counts them). Counts and times only, never the words. The phone page reads
// it for one line under Voice correction.
import type { Ear } from "../config/ear.ts";

/** Who asked: the operator's own take, a replayed one, or the hourly probe (ear/correction-probe.ts). */
export const SOURCES = ["real", "practice", "probe"] as const;
export type Source = (typeof SOURCES)[number];

export interface Tally {
  asked: number;
  /** Arrived before the cutoff, `unchanged` included. */
  inTime: number;
  /** Arrived in time with the same text, so nothing on screen changed. */
  unchanged: number;
  /** Arrived after the cutoff and was dropped. */
  late: number;
  /** Errored, broke the reply contract, or never came. */
  failed: number;
  /** Of every answer, late ones included. Null with none. */
  p50Ms: number | null;
  p90Ms: number | null;
}

export type BySource = Record<Source | "all", Tally>;

export interface CorrectionStats {
  /** The cutoff the outcomes were judged against. */
  limitMs: number;
  windows: { hour: BySource; day: BySource; week: BySource };
  /** The last week by hour of day on the ear's clock, index 0 to 23. */
  byHour: BySource[];
}

export const EMPTY_TALLY: Tally = { asked: 0, inTime: 0, unchanged: 0, late: 0, failed: 0, p50Ms: null, p90Ms: null };

const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
const ms = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

function decodeTally(v: unknown): Tally {
  const o = (v ?? {}) as Record<string, unknown>;
  return { asked: count(o.asked), inTime: count(o.inTime), unchanged: count(o.unchanged), late: count(o.late), failed: count(o.failed), p50Ms: ms(o.p50Ms), p90Ms: ms(o.p90Ms) };
}

function decodeBySource(v: unknown): BySource {
  const o = (v ?? {}) as Record<string, unknown>;
  return { real: decodeTally(o.real), practice: decodeTally(o.practice), probe: decodeTally(o.probe), all: decodeTally(o.all) };
}

export function decodeCorrectionStats(v: unknown): CorrectionStats | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  const w = o.windows as Record<string, unknown> | undefined;
  if (typeof o.limitMs !== "number" || !w || !Array.isArray(o.byHour) || o.byHour.length !== 24) return null;
  return { limitMs: o.limitMs, windows: { hour: decodeBySource(w.hour), day: decodeBySource(w.day), week: decodeBySource(w.week) }, byHour: o.byHour.map(decodeBySource) };
}

export const correctionStatsUrl = (ear: Ear): string => `${ear.url.replace(/^ws/, "http").replace(/\/+$/, "")}/v1/corrections`;

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** The ear's counts. Throws when the ear is older than the route or does not answer. */
export async function readCorrectionStats(ear: Ear, fetchFn: Fetch = fetch): Promise<CorrectionStats> {
  const res = await fetchFn(correctionStatsUrl(ear), { headers: { authorization: `Bearer ${ear.secret}` }, signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`the ear answered ${res.status}`);
  const s = decodeCorrectionStats(await res.json().catch(() => null));
  if (!s) throw new Error("this ear does not count its corrections");
  return s;
}
