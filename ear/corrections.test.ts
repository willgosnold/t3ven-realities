import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { arrivedWithin, readTimings, summarize, timingLog, type TimingLog } from "./corrections.ts";

const HAIKU = { model: "haiku", effort: "low" } as const;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** A log on a clock the test moves; `answer` resolves a correction `ms` after it was asked. */
function setup(start = Date.UTC(2026, 11, 9, 8)) {
  const dir = mkdtempSync(join(tmpdir(), "t3ven-timing-"));
  const clock = { t: start };
  const log = timingLog(join(dir, "ear.json"), { using: () => HAIKU, now: () => clock.t });
  const answer = (l: TimingLog, source: "real" | "practice" | "probe", raw: string, revised: string | null, ms: number) => {
    const p = l.watch(source, raw, Promise.resolve().then(() => ((clock.t += ms), revised)));
    return p;
  };
  return { dir, clock, log, answer };
}

test("each correction counts as fixed, unchanged, late or failed with its time, and the file never holds a word", async () => {
  const { dir, log, answer } = setup();
  expect((await answer(log, "real", "move the ear behind tail scale", "Move the ear behind Tailscale.", 900))!.outcome).toBe("fixed");
  expect((await answer(log, "real", "Stop.", "Stop.", 700))!.outcome).toBe("unchanged");
  expect((await answer(log, "real", "ask shivon", "Ask Siobhan.", 1600))!.outcome).toBe("late");
  expect((await answer(log, "real", "ask shivon", null, 400))!.outcome).toBe("failed");
  const failed = await log.watch("real", "ask shivon", Promise.reject(new Error("claude exited")));
  expect(failed!.outcome).toBe("failed");

  const file = join(dir, "ear.json");
  const text = readFileSync(file, "utf8");
  for (const word of ["tail", "Tailscale", "Stop", "shivon", "Siobhan"]) expect(text).not.toContain(word);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(statSync(dir).mode & 0o777).toBe(0o700);
  expect(summarize(readTimings(dir, Date.UTC(2026, 11, 9, 8, 1)), Date.UTC(2026, 11, 9, 8, 1)).windows.hour.real).toMatchObject({ asked: 5, inTime: 2, unchanged: 1, late: 1, failed: 2 });
});

test("a correction that never answers counts as failed once given up on", async () => {
  const dir = mkdtempSync(join(tmpdir(), "t3ven-timing-"));
  const log = timingLog(join(dir, "ear.json"), { using: () => HAIKU, giveUpMs: 20 });
  expect((await log.watch("real", "hello", new Promise(() => {})))!.outcome).toBe("failed");
});

test("with no model on nothing is asked, so nothing is counted", async () => {
  const dir = mkdtempSync(join(tmpdir(), "t3ven-timing-"));
  for (const using of [() => null, () => ({ model: "off", effort: "low" }) as const]) {
    expect(await timingLog(join(dir, "ear.json"), { using }).watch("real", "hello", Promise.resolve(null))).toBeNull();
  }
  expect(readTimings(dir)).toEqual([]);
});

test("the file stays small: minutes fold into hours after a day, and hours go after 31 days", async () => {
  const { dir, clock, log, answer } = setup();
  const start = clock.t;
  // One correction every 20 minutes for 40 days.
  for (let i = 0; i < 40 * 72; i++) {
    clock.t = start + i * 20 * 60_000;
    await answer(log, "probe", "hello", "Hello.", 1000 + (i % 10) * 100);
  }
  const buckets = readTimings(dir, clock.t);
  const minutes = buckets.filter((b) => b.span === "minute");
  expect(minutes.length).toBe(72);
  expect(minutes.every((b) => b.at > clock.t - DAY)).toBe(true);
  expect(buckets.filter((b) => b.span === "hour").length).toBeLessThanOrEqual(31 * 24);
  expect(Math.min(...buckets.map((b) => b.at))).toBeGreaterThanOrEqual(clock.t - 31 * DAY);
  expect(statSync(join(dir, "ear.json")).size).toBeLessThan(200_000);
  // Folding keeps every count and time: a week still holds 7 x 72 corrections.
  expect(summarize(buckets, clock.t).windows.week.probe.asked).toBe(7 * 72);
});

test("the summary gives each window per source, the median and 90th percentile, the share in time at any limit, and the hour of day", async () => {
  const { dir, clock, log, answer } = setup(new Date(2026, 11, 9, 19, 0).getTime());
  const evening = new Date(clock.t).getHours();
  for (const ms of [1000, 1200, 1400, 1600, 3000]) await answer(log, "probe", "hello", "Hello.", ms);
  clock.t += 2 * HOUR;
  await answer(log, "real", "hello", "Hello.", 800);
  // Another writer's file in the same folder: the probe's.
  const probe = timingLog(join(dir, "probe.json"), { using: () => ({ model: "opus", effort: "low" }), now: () => clock.t });
  await answer(probe, "probe", "hello", null, 100);

  const buckets = readTimings(dir, clock.t);
  const s = summarize(buckets, clock.t, 1500);
  expect(s.windows.hour.probe).toMatchObject({ asked: 1, failed: 1, p50Ms: null });
  expect(s.windows.hour.real).toMatchObject({ asked: 1, inTime: 1 });
  expect(s.windows.day.probe).toEqual({ asked: 6, inTime: 3, unchanged: 0, late: 2, failed: 1, p50Ms: 1425, p90Ms: 3025 });
  expect(s.windows.day.all.asked).toBe(7);
  expect(s.windows.week.practice.asked).toBe(0);
  expect(s.byHour[evening]!.probe.asked).toBe(5);
  expect(s.byHour[(evening + 1) % 24]!.all.asked).toBe(0);
  const probes = buckets.filter((b) => b.source === "probe");
  expect([1500, 2000, 2500, 3000, 3100].map((ms) => arrivedWithin(probes, ms))).toEqual([3, 4, 4, 4, 5]);
});
