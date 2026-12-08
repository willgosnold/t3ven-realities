// HUD digest compliance per suffix label and model, from the collected fixtures.
//   bun scripts/t3po-hud-measure.ts [--misses]
// Compliant: extractHud finds a block of 1 to 4 lines, each at most 48 characters once cleaned,
// with nothing after the block. ASCII is reported apart, since extractHud folds it anyway.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { HUD_MAX_LINES, extractHud } from "../src/t3po/hud.ts";
import type { Sample } from "./t3po-hud-collect.ts";

const WIDTH = 48;
const dir = join(import.meta.dir, "../src/t3po/fixtures");
const samples: Sample[] = [];
for (const f of readdirSync(dir).filter((f) => f.startsWith("hud-") && f.endsWith(".json")).sort())
  samples.push(...((await Bun.file(join(dir, f)).json()) as Sample[]));

type Verdict = "ok" | "missing" | "too many lines" | "too wide" | "text after block" | "failed run";

export function verdict(s: Sample): Verdict {
  if (s.status !== "completed") return "failed run";
  const { hud } = extractHud(s.reply);
  if (!hud) return "missing";
  if (hud.length > HUD_MAX_LINES) return "too many lines";
  if (hud.some((l) => l.length > WIDTH)) return "too wide";
  const last = s.reply.trimEnd().split("\n").filter((l) => l.trim() && !/^\s*(```|~~~)/.test(l)).at(-1) ?? "";
  if (extractHud(`HUD:\n${last}`).hud?.[0] !== hud.at(-1)) return "text after block";
  return "ok";
}

const groups = new Map<string, Sample[]>();
for (const s of samples) groups.set(`${s.label} ${s.set}  ${s.model}`, [...(groups.get(`${s.label} ${s.set}  ${s.model}`) ?? []), s]);

console.log("label  model                                   ok/n   ascii  median s  misses");
for (const [key, ss] of groups) {
  const v = ss.map(verdict);
  const ok = v.filter((x) => x === "ok").length;
  const ascii = ss.filter((s) => /^[\x00-\x7f]*$/.test(s.reply.slice(s.reply.lastIndexOf("HUD")))).length;
  const ms = ss.map((s) => s.ms).sort((a, b) => a - b)[Math.floor(ss.length / 2)]!;
  const misses = [...new Set(v.filter((x) => x !== "ok"))].map((x) => `${x} x${v.filter((y) => y === x).length}`);
  console.log(`${key.padEnd(46)} ${`${ok}/${ss.length}`.padStart(6)} ${String(ascii).padStart(6)} ${(ms / 1000).toFixed(1).padStart(9)}  ${misses.join(", ")}`);
  if (process.argv.includes("--misses"))
    ss.forEach((s, i) => v[i] !== "ok" && console.log(`--- ${v[i]} (rep ${s.rep} turn ${s.turn})\n${s.reply.slice(-600)}\n`));
}
