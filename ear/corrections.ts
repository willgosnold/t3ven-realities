// How long each correction the ear asks for takes, and whether it arrives in time. Counts and
// times only, never a word of the text. Each writer keeps its own file in the ear's data
// directory (mode 0600): the ear writes ear.json and the hourly probe probe.json, so neither waits
// on the other, and readers merge every file in the folder. Minutes are kept for a day, then folded
// into hours, which are kept for 31 days. docs/EAR.md, Correction timing.
import { chmodSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { REVISE_WITHIN_MS } from "../src/voice/protocol.ts";
import { EMPTY_TALLY, SOURCES, type BySource, type CorrectionStats, type Source, type Tally } from "../src/voice/corrections.ts";
import type { Correction } from "../src/voice/earSettings.ts";
import { dataDir } from "./models.ts";

/** Fixed and unchanged arrived in time; late arrived after the cutoff and was dropped. */
export const OUTCOMES = ["fixed", "unchanged", "late", "failed"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** One correction, as counted. */
export interface Asked {
  at: number;
  source: Source;
  model: string;
  effort: string;
  ms: number;
  outcome: Outcome;
}

/** The corrections of one minute (or, older than a day, one hour) from one source on one model and effort. */
export interface Bucket {
  at: number;
  span: "minute" | "hour";
  source: Source;
  model: string;
  effort: string;
  outcomes: Record<Outcome, number>;
  /** Every answer's time, failures aside, as a count per BIN_MS-wide bin: bin 3 holds 150 to 199 ms. */
  bins: Record<string, number>;
}

export const BIN_MS = 50;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Past this a correction counts as failed even if it answers later: the take is long gone. */
const GIVE_UP_MS = 30_000;
const KEEP_MS = 31 * DAY;

export const timingDir = () => join(dataDir(), "correction-timing");

export function outcomeOf(raw: string, revised: string | null, ms: number, limitMs = REVISE_WITHIN_MS): Outcome {
  if (revised === null) return "failed";
  if (ms >= limitMs) return "late";
  return revised === raw ? "unchanged" : "fixed";
}

const keyOf = (b: Pick<Bucket, "span" | "at" | "source" | "model" | "effort">) => `${b.span} ${b.at} ${b.source} ${b.model} ${b.effort}`;

/** Folds minutes older than a day into their hour, drops what is older than 31 days, and merges buckets that share a key. */
export function compact(buckets: readonly Bucket[], now: number): Bucket[] {
  const out = new Map<string, Bucket>();
  for (const b of buckets) {
    if (b.at < now - KEEP_MS) continue;
    const old = b.span === "minute" && b.at < now - DAY;
    const into = old ? { ...b, span: "hour" as const, at: Math.floor(b.at / HOUR) * HOUR } : b;
    const key = keyOf(into);
    const had = out.get(key);
    if (!had) {
      out.set(key, { ...into, outcomes: { ...b.outcomes }, bins: { ...b.bins } });
      continue;
    }
    for (const o of OUTCOMES) had.outcomes[o] += b.outcomes[o];
    for (const [bin, n] of Object.entries(b.bins)) had.bins[bin] = (had.bins[bin] ?? 0) + n;
  }
  return [...out.values()].sort((a, b) => a.at - b.at);
}

const bucketOf = (a: Asked): Bucket => ({
  at: Math.floor(a.at / MINUTE) * MINUTE,
  span: "minute",
  source: a.source,
  model: a.model,
  effort: a.effort,
  outcomes: Object.fromEntries(OUTCOMES.map((o) => [o, o === a.outcome ? 1 : 0])) as Record<Outcome, number>,
  bins: a.outcome === "failed" ? {} : { [Math.floor(a.ms / BIN_MS)]: 1 },
});

function decodeBucket(v: unknown): Bucket | null {
  const b = (v ?? {}) as Record<string, unknown>;
  const o = (b.outcomes ?? {}) as Record<string, unknown>;
  const bins = (b.bins ?? {}) as Record<string, unknown>;
  if (typeof b.at !== "number" || (b.span !== "minute" && b.span !== "hour") || !SOURCES.includes(b.source as Source) || typeof b.model !== "string" || typeof b.effort !== "string") return null;
  const n = (x: unknown) => (typeof x === "number" && x > 0 ? Math.floor(x) : 0);
  return {
    at: b.at, span: b.span, source: b.source as Source, model: b.model, effort: b.effort,
    outcomes: Object.fromEntries(OUTCOMES.map((k) => [k, n(o[k])])) as Record<Outcome, number>,
    bins: Object.fromEntries(Object.entries(bins).filter(([k, x]) => /^\d+$/.test(k) && n(x) > 0).map(([k, x]) => [k, n(x)])),
  };
}

function load(file: string): Bucket[] {
  try {
    const v = JSON.parse(readFileSync(file, "utf8")) as { buckets?: unknown };
    return (Array.isArray(v.buckets) ? v.buckets : []).map(decodeBucket).filter((b): b is Bucket => b !== null);
  } catch {
    return [];
  }
}

function save(file: string, buckets: readonly Bucket[]) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ buckets }) + "\n", { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, file);
}

export interface TimingLog {
  /** Times one correction from now, and counts it once it answers, fails or is given up on. Null: no model is on, so nothing was asked. */
  watch(source: Source, raw: string, revising: Promise<string | null>): Promise<Asked | null>;
}

/** The log one process writes. `using` says which model and effort a correction asked now runs on, or null when none is on. */
export function timingLog(file: string, opts: { using: () => Correction | null; now?: () => number; limitMs?: number; giveUpMs?: number }): TimingLog {
  const now = opts.now ?? Date.now;
  let buckets = compact(load(file), now());
  return {
    async watch(source, raw, revising) {
      const at = now();
      const on = opts.using();
      if (!on || on.model === "off") return null;
      const { model, effort } = on;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const givenUp = new Promise<"gave up">((r) => (timer = setTimeout(() => r("gave up"), opts.giveUpMs ?? GIVE_UP_MS)));
      const revised = await Promise.race([revising.catch(() => null), givenUp]);
      clearTimeout(timer);
      const ms = now() - at;
      const asked: Asked = { at, source, model, effort, ms, outcome: revised === "gave up" ? "failed" : outcomeOf(raw, revised, ms, opts.limitMs) };
      buckets = compact([...buckets, bucketOf(asked)], now());
      try {
        save(file, buckets);
      } catch (e) {
        console.error(`ear: could not keep a correction's timing: ${e instanceof Error ? e.message : String(e)}`);
      }
      return asked;
    },
  };
}

/** Every writer's buckets in `dir`, merged. */
export function readTimings(dir: string, now = Date.now()): Bucket[] {
  let files: string[];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  } catch {
    return [];
  }
  return compact(files.flatMap((f) => load(join(dir, f))), now);
}

/** Answers that arrived within `ms`. */
export function arrivedWithin(buckets: readonly Bucket[], ms: number): number {
  let n = 0;
  for (const b of buckets) for (const [bin, c] of Object.entries(b.bins)) if ((Number(bin) + 1) * BIN_MS <= ms) n += c;
  return n;
}

/** The time at quantile `p` of the answers, as its bin's middle. Null with none. */
function quantile(buckets: readonly Bucket[], p: number): number | null {
  const bins = new Map<number, number>();
  for (const b of buckets) for (const [bin, c] of Object.entries(b.bins)) bins.set(Number(bin), (bins.get(Number(bin)) ?? 0) + c);
  const total = [...bins.values()].reduce((a, c) => a + c, 0);
  if (!total) return null;
  const rank = Math.max(1, Math.ceil(p * total));
  let seen = 0;
  for (const bin of [...bins.keys()].sort((a, b) => a - b)) {
    seen += bins.get(bin)!;
    if (seen >= rank) return bin * BIN_MS + BIN_MS / 2;
  }
  return null;
}

export function tally(buckets: readonly Bucket[]): Tally {
  if (!buckets.length) return EMPTY_TALLY;
  const sum = (o: Outcome) => buckets.reduce((a, b) => a + b.outcomes[o], 0);
  const [fixed, unchanged, late, failed] = OUTCOMES.map(sum) as [number, number, number, number];
  return { asked: fixed + unchanged + late + failed, inTime: fixed + unchanged, unchanged, late, failed, p50Ms: quantile(buckets, 0.5), p90Ms: quantile(buckets, 0.9) };
}

const bySource = (buckets: readonly Bucket[]): BySource => ({
  real: tally(buckets.filter((b) => b.source === "real")),
  practice: tally(buckets.filter((b) => b.source === "practice")),
  probe: tally(buckets.filter((b) => b.source === "probe")),
  all: tally(buckets),
});

/** What GET .../v1/corrections answers. Hours of day are on this machine's clock. */
export function summarize(buckets: readonly Bucket[], now: number, limitMs = REVISE_WITHIN_MS): CorrectionStats {
  const since = (ms: number) => buckets.filter((b) => b.at >= now - ms);
  const week = since(7 * DAY);
  return {
    limitMs,
    windows: { hour: bySource(since(HOUR)), day: bySource(since(DAY)), week: bySource(week) },
    byHour: Array.from({ length: 24 }, (_, h) => bySource(week.filter((b) => new Date(b.at).getHours() === h))),
  };
}
