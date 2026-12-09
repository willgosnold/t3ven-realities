#!/usr/bin/env bun
// How often the ear's correction arrived in time, from the counts the ear and the hourly probe keep
// (ear/corrections.ts): by day, and by hour of day, with the share of all asked that would have
// arrived in time at each limit below. Counts and times only. Run it on the ear's machine.
//
//   bun scripts/correction-report.ts [--days 7] [--dir ~/.local/share/t3ven-ear/correction-timing]
//
// Times are each answer's 50 ms bin, by its middle. A failure never arrives, so it counts against
// every limit.
import { parseArgs } from "node:util";
import { arrivedWithin, readTimings, tally, timingDir, type Bucket } from "../ear/corrections.ts";
import { REVISE_WITHIN_MS } from "../src/voice/protocol.ts";

const LIMITS = [1500, 2000, 2500, 3000];
const { values } = parseArgs({ options: { days: { type: "string", default: "7" }, dir: { type: "string" } } });
const now = Date.now();
const buckets = readTimings(values.dir ?? timingDir(), now).filter((b) => b.at >= now - Number(values.days) * 86_400_000);

const s = (ms: number | null) => (ms === null ? "-" : (ms / 1000).toFixed(2));
const pct = (n: number, of: number) => (of ? `${Math.round((100 * n) / of)}%` : "-");
const head = (first: string[]) => {
  const cols = [...first, "Asked", "In time", "Late", "Failed", "p50 s", "p90 s", ...LIMITS.map((l) => `by ${(l / 1000).toFixed(1)} s`)];
  return `| ${cols.join(" | ")} |\n|${cols.map(() => "---").join("|")}|`;
};
const row = (first: string[], bs: readonly Bucket[]) => {
  const t = tally(bs);
  return `| ${[...first, t.asked, t.inTime, t.late, t.failed, s(t.p50Ms), s(t.p90Ms), ...LIMITS.map((l) => pct(arrivedWithin(bs, l), t.asked))].join(" | ")} |`;
};
const groups = <K extends string>(bs: readonly Bucket[], key: (b: Bucket) => K) => {
  const out = new Map<K, Bucket[]>();
  for (const b of bs) out.set(key(b), [...(out.get(key(b)) ?? []), b]);
  return [...out.entries()].sort(([a], [b]) => a.localeCompare(b));
};
const day = (b: Bucket) => new Date(b.at).toLocaleDateString("sv-SE");
const hour = (b: Bucket) => String(new Date(b.at).getHours()).padStart(2, "0");

if (!buckets.length) {
  console.log(`No corrections counted in the last ${values.days} days.`);
  process.exit(0);
}
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
console.log(`Corrections over the last ${values.days} days, ${new Date(buckets[0]!.at).toLocaleString("sv-SE")} to ${new Date(buckets.at(-1)!.at).toLocaleString("sv-SE")} ${zone}. The ear keeps a correction that arrives within ${REVISE_WITHIN_MS} ms.\n`);
console.log("By day\n");
console.log(head(["Day", "Source", "Model"]));
for (const [d, bs] of groups(buckets, day)) for (const [k, g] of groups(bs, (b) => `${b.source} | ${b.model} ${b.effort}`)) console.log(row([d, ...k.split(" | ")], g));
console.log(row(["All", "", ""], buckets));
console.log(`\nBy hour of day, ${zone}, every source\n`);
console.log(head(["Hour"]));
for (const [h, bs] of groups(buckets, hour)) console.log(row([h], bs));
