// HUD digest and NEXT option compliance per suffix label and model, from the collected fixtures.
//   bun scripts/t3po-hud-measure.ts [--misses] [--next] [--blind <out.json> <label>]
// HUD compliant: extractHud finds a block of 1 to 4 lines, each at most 48 characters once
// cleaned, with nothing after the block (the NEXT lines count as the block). ASCII is reported
// apart, since extractHud folds it anyway.
// NEXT: `absent` (no marker under the HUD lines), `none` (a marker and no option, or "none"),
// `options` (extractHud returns some), `dropped` (a marker with lines extractHud refused:
// malformed, or every option a placeholder). `--next` prints every reply's options.
// `--blind` writes every v2 turn's candidates, without model or source, for a judge, and the key
// beside it.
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
type Next = "absent" | "none" | "options" | "dropped" | "-";

const lines = (s: Sample) => s.reply.replace(/\r\n?/g, "\n").split("\n");
const HUD_AT = /^[\s>*_#-]*\**\s*HUD\s*\**\s*(?:[:\-]|$)/i;
const lastHud = (ls: string[]) => ls.length - 1 - [...ls].reverse().findIndex((l) => HUD_AT.test(l));

export function verdict(s: Sample): Verdict {
  if (s.status !== "completed") return "failed run";
  const { hud } = extractHud(s.reply);
  if (!hud) return "missing";
  if (hud.length > HUD_MAX_LINES) return "too many lines";
  if (hud.some((l) => l.length > WIDTH)) return "too wide";
  const ls = lines(s);
  const after = extractHud(ls.slice(lastHud(ls)).join("\n")).body;
  return after ? "text after block" : "ok";
}

/** The raw lines under a NEXT marker after the HUD block, or null without a marker. */
function rawNext(s: Sample): string[] | null {
  const ls = lines(s);
  const at = ls.findIndex((l, i) => i > lastHud(ls) && /^[\s>*_#-]*\**\s*NEXT\s*\**\s*:?\s*\**\s*$/i.test(l));
  if (at < 0) return null;
  return ls.slice(at + 1).filter((l) => l.trim() && !/^\s*(```|~~~)/.test(l));
}

export function nextVerdict(s: Sample): Next {
  if (s.status !== "completed" || !extractHud(s.reply).hud) return "-";
  const raw = rawNext(s);
  if (raw === null) return "absent";
  if (extractHud(s.reply).next.length) return "options";
  return raw.every((l) => /^\W*(none|n\/a|nothing)?\W*$/i.test(l)) ? "none" : "dropped";
}

const groups = new Map<string, Sample[]>();
for (const s of samples) groups.set(`${s.label} ${s.set}  ${s.model}`, [...(groups.get(`${s.label} ${s.set}  ${s.model}`) ?? []), s]);

const count = <T>(xs: T[], x: T) => xs.filter((y) => y === x).length;
console.log("label  model                                   ok/n   ascii  median s  next: opts absent none dropped  mean  misses");
for (const [key, ss] of groups) {
  const v = ss.map(verdict);
  const nv = ss.map(nextVerdict);
  const ok = count(v, "ok");
  const ascii = ss.filter((s) => /^[\x00-\x7f]*$/.test(s.reply.slice(s.reply.lastIndexOf("HUD")))).length;
  const ms = ss.map((s) => s.ms).sort((a, b) => a - b)[Math.floor(ss.length / 2)]!;
  const misses = [...new Set(v.filter((x) => x !== "ok"))].map((x) => `${x} x${count(v, x)}`);
  const opts = ss.map((s) => extractHud(s.reply).next.length).filter((n) => n > 0);
  const mean = opts.length ? (opts.reduce((a, b) => a + b, 0) / opts.length).toFixed(1) : "-";
  const next = nv.includes("-") && nv.every((x) => x === "-") ? "" : [count(nv, "options"), count(nv, "absent"), count(nv, "none"), count(nv, "dropped")].map((n) => String(n).padStart(5)).join("");
  console.log(`${key.padEnd(46)} ${`${ok}/${ss.length}`.padStart(6)} ${String(ascii).padStart(6)} ${(ms / 1000).toFixed(1).padStart(9)}  ${next.padEnd(26)} ${mean.padStart(4)}  ${misses.join(", ")}`);
  if (process.argv.includes("--misses"))
    ss.forEach((s, i) => v[i] !== "ok" && console.log(`--- ${v[i]} (rep ${s.rep} turn ${s.turn})\n${s.reply.slice(-600)}\n`));
  if (process.argv.includes("--next"))
    ss.forEach((s, i) => console.log(`    ${nv[i]!.padEnd(8)} ${s.prompt.slice(0, 50).padEnd(50)}  ${JSON.stringify(extractHud(s.reply).next)}${nv[i] === "dropped" ? `  raw ${JSON.stringify(rawNext(s))}` : ""}`));
}

const blindAt = process.argv.indexOf("--blind");
if (blindAt >= 0) {
  // With docs/shots/next-rows/vs-suggestion-<label>.json, a T3 Code suggestion the options did not cover
  // joins the candidates of the last turn of its thread, so the judge scores both sources alike.
  type Pair = { set: string; model: string; rep: number; suggestion: string | null; covered: boolean | null };
  const label = process.argv[blindAt + 2] ?? "v2";
  const pairs: Pair[] = await Bun.file(join(import.meta.dir, `../docs/shots/next-rows/vs-suggestion-${label}.json`)).json().catch(() => []);
  const last = (s: Sample) => Math.max(...samples.filter((x) => x.label === label && x.set === s.set && x.model === s.model && x.rep === s.rep).map((x) => x.turn)) === s.turn;
  const extra = (s: Sample) =>
    last(s) ? pairs.filter((p) => p.suggestion && !p.covered && p.set === s.set && s.model.endsWith(`/${p.model}`) && p.rep === s.rep).map((p) => p.suggestion!) : [];
  const items = samples
    .filter((s) => s.label === label && s.status === "completed")
    .map((s) => ({ s, options: extractHud(s.reply).next, suggestions: extra(s) }))
    .filter((x) => x.options.length + x.suggestions.length > 0)
    .map((x) => ({ ...x, id: Bun.hash(`${x.s.model}${x.s.set}${x.s.rep}${x.s.turn}`).toString(36) }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const shuffle = (xs: string[], seed: string) => [...xs].sort((a, b) => Number(Bun.hash(seed + a) % 1000n) - Number(Bun.hash(seed + b) % 1000n));
  const blind = items.map((x) => {
    const { hud, body } = extractHud(x.s.reply);
    return { id: x.id, asked: x.s.prompt, reply: body.slice(-1500), hud, candidates: shuffle([...new Set([...x.options, ...x.suggestions])], x.id) };
  });
  const key = items.map((x) => ({ id: x.id, model: x.s.model, set: x.s.set, rep: x.s.rep, turn: x.s.turn, options: x.options, suggestions: x.suggestions }));
  await Bun.write(process.argv[blindAt + 1]!, JSON.stringify(blind, null, 2) + "\n");
  await Bun.write(process.argv[blindAt + 1]!.replace(/\.json$/, "-key.json"), JSON.stringify(key, null, 2) + "\n");
  console.log(`\n${blind.length} turns, ${blind.reduce((n, b) => n + b.candidates.length, 0)} candidates written for a blind judge`);
}

// `--judged <judged.json>`: the judge's verdicts joined with the key written beside the blind file,
// as sendable over judged, per source and model and per source and set.
const judgedAt = process.argv.indexOf("--judged");
if (judgedAt >= 0) {
  type Verdict = { id: string; candidate: string; verdict: "yes" | "no" };
  type Key = { id: string; model: string; set: string; options: string[]; suggestions: string[] };
  const file = process.argv[judgedAt + 1]!;
  const verdicts: Verdict[] = await Bun.file(file).json();
  const key: Key[] = await Bun.file(file.replace("judged-", "blind-").replace(/\.json$/, "-key.json")).json();
  const byId = new Map(key.map((k) => [k.id, k]));
  const tally = new Map<string, [number, number]>();
  const add = (k: string, yes: boolean) => {
    const [y, n] = tally.get(k) ?? [0, 0];
    tally.set(k, [y + (yes ? 1 : 0), n + 1]);
  };
  for (const v of verdicts) {
    const k = byId.get(v.id)!;
    const source = k.options.includes(v.candidate) ? "agent" : "t3";
    for (const group of [`${source} all`, `${source} ${k.model.split("/")[1]}`, `${source} set ${k.set}`]) add(group, v.verdict === "yes");
  }
  console.log(`\nsendable, judged blind (${verdicts.length} candidates)`);
  for (const [k, [y, n]] of [...tally].sort()) console.log(`${k.padEnd(34)} ${`${y}/${n}`.padStart(8)}  ${Math.round((100 * y) / n)}%`);
}
