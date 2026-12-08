#!/usr/bin/env bun
// Sums up saved t3po-check.ts logs into one markdown table per side.
//   bun scripts/t3po-runs.ts <dir>
// A log is <wave>-<side>.log, such as w3-OL.log. Prints passes, the median and range of T-3PO's
// seconds, median tokens in and out per scenario, and whether T-3PO delivered each relay the
// way asked (steer as `steer`, follow-up as `queued_turn`), apart from what the counter then did.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) throw new Error("usage: t3po-runs.ts <dir of logs>");

const SCENARIOS = [
  ["question", "plain question"],
  ["clear", "clear project"],
  ["plausible", "two plausible projects"],
  ["none", "no evidence"],
  ["undo", "undo that"],
  ["status", "status"],
  ["steer", "steer relayed"],
  ["queue", "queued follow-up"],
] as const;

interface Run {
  wave: string;
  pass: Map<string, boolean>;
  seconds: Map<string, number>;
  tokens: Map<string, { input: number; output: number }>;
  reported: string;
  steerDelivered: boolean;
  queueDelivered: boolean;
}

function parse(file: string): Run | null {
  const text = readFileSync(file, "utf8");
  const summary = text.match(/^\d+\/\d+ passed .*seconds (\S+)/m);
  if (!summary) return null;
  const pass = new Map<string, boolean>();
  for (const m of text.matchAll(/^=== (PASS|FAIL) {2}(.+?)(?: {2}\(|$)/gm)) pass.set(m[2]!, m[1] === "PASS");
  const seconds = new Map(summary[1]!.split(",").map((kv) => [kv.split("=")[0]!, Number(kv.split("=")[1])] as const));
  const tokens = new Map<string, { input: number; output: number }>();
  const usage = text.match(/^tokens in\/out (\S+) {2}reported model (\S+)/m);
  for (const kv of usage?.[1]?.split(",") ?? []) {
    const [name, v] = kv.split("=");
    const [input, output] = v!.split("/");
    tokens.set(name!, { input: Number(input!.replace("k", "")) * 1000, output: Number(output) });
  }
  return {
    wave: file.split("/").at(-1)!.split("-")[0]!,
    pass,
    seconds,
    tokens,
    reported: usage?.[2] ?? "?",
    steerDelivered: /^alpha at .*messages turn_start, steer/m.test(text),
    queueDelivered: /^bravo messages: turn_start, queued_turn/m.test(text),
  };
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};
const fmt = (n: number) => n.toFixed(1);

const bySide = new Map<string, Run[]>();
for (const f of readdirSync(dir).filter((f) => f.endsWith(".log")).sort()) {
  const run = parse(join(dir, f));
  const side = f.replace(/\.log$/, "").split("-").slice(1).join("-");
  if (run) bySide.set(side, [...(bySide.get(side) ?? []), run]);
}

for (const [side, runs] of bySide) {
  console.log(`\n### ${side}: ${runs.length} runs, reported model ${[...new Set(runs.map((r) => r.reported))].join(", ")}\n`);
  console.log("| Scenario | Passed | T-3PO s, median (range) | Tokens in / out, median |");
  console.log("|---|---|---|---|");
  const all: number[] = [];
  for (const [key, name] of SCENARIOS) {
    const secs = runs.map((r) => r.seconds.get(key)).filter((s): s is number => s !== undefined);
    all.push(...secs);
    const ins = runs.map((r) => r.tokens.get(key)?.input).filter((n): n is number => n !== undefined);
    const outs = runs.map((r) => r.tokens.get(key)?.output).filter((n): n is number => n !== undefined);
    const passed = runs.filter((r) => r.pass.get(name)).length;
    const tok = ins.length ? `${Math.round(median(ins) / 1000)}k / ${median(outs)}` : "?";
    console.log(`| ${name} | ${passed}/${runs.length} | ${fmt(median(secs))} (${fmt(Math.min(...secs))} to ${fmt(Math.max(...secs))}) | ${tok} |`);
  }
  console.log(`| fence audit | ${runs.filter((r) => r.pass.get("fence audit")).length}/${runs.length} | | |`);
  const total = runs.reduce((n, r) => n + [...r.pass.values()].filter(Boolean).length, 0);
  console.log(`\n${total}/${runs.length * 9} checks passed. Median reply ${fmt(median(all))} s over ${all.length} replies.`);
  console.log(`Relays delivered as asked: steer ${runs.filter((r) => r.steerDelivered).length}/${runs.length}, queue ${runs.filter((r) => r.queueDelivered).length}/${runs.length}.`);
  console.log(`Per wave: ${runs.map((r) => `${r.wave} ${[...r.pass.values()].filter(Boolean).length}/9`).join(", ")}`);
}
