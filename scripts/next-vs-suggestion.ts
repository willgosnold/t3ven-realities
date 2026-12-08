// T3 Code's prompt suggestion beside the agent's NEXT options, on the same demo turns.
//   bun scripts/next-vs-suggestion.ts <label> [out.json]
// Run it after t3po-hud-collect.ts and before demo.ts cleanup: T3 keeps only each thread's latest
// suggestion, in memory. For each of this checkout's `hud <label>` threads it pairs that
// suggestion, if it still applies to the thread's latest run, with the options extractHud reads
// from the latest reply. `covered`: an option says what the suggestion says (phraseKey), or the
// suggestion's words all appear in one option.
import { phraseKey } from "../src/hud/phrases.ts";
import { suggestionFor } from "../src/t3/suggestion.ts";
import type { Suggestion } from "../src/t3/types.ts";
import { extractHud } from "../src/t3po/hud.ts";
import { connectLive } from "./lib/live.ts";
import { demoTag } from "./lib/tag.ts";

const [label, out] = process.argv.slice(2);
if (!label) throw new Error("usage: next-vs-suggestion.ts <label> [out.json]");
const live = await connectLive();
const prefix = `${demoTag()}: hud ${label} `;
const mine = [...live.shell.values()].filter((t) => t.title.startsWith(prefix) && !t.pendingRuntimeRequest);

const words = (s: string) => new Set(phraseKey(s).split(" ").filter(Boolean));
const covers = (option: string, suggestion: string) =>
  phraseKey(option) === phraseKey(suggestion) || [...words(suggestion)].every((w) => words(option).has(w));

const rows = await Promise.all(
  mine.map(async (t) => {
    const suggestion = await new Promise<Suggestion | null>((resolve) => {
      const stop = live.client.subscribeSuggestion(t.id, (s) => (stop(), resolve(s)));
      setTimeout(() => resolve(null), 8000);
    });
    const feed = await live.client.readThread(t.id);
    const options = feed.reply ? extractHud(feed.reply.text).next : [];
    const text = suggestionFor(t, suggestion);
    const [set, model, rep] = t.title.slice(prefix.length).split(" ");
    return { set, model, rep: Number(rep), status: t.status, suggestion: text, options, covered: text ? options.some((o) => covers(o, text)) : null };
  }),
);

const by = new Map<string, typeof rows>();
for (const r of rows) by.set(`${r.set} ${r.model}`, [...(by.get(`${r.set} ${r.model}`) ?? []), r]);
console.log("set model                       threads  suggested  options  both  covered");
for (const [key, rs] of [...by].sort()) {
  const n = (f: (r: (typeof rows)[number]) => boolean) => rs.filter(f).length;
  console.log(`${key.padEnd(34)} ${String(rs.length).padStart(4)} ${String(n((r) => !!r.suggestion)).padStart(9)} ${String(n((r) => r.options.length > 0)).padStart(8)} ${String(n((r) => !!r.suggestion && r.options.length > 0)).padStart(5)} ${String(n((r) => r.covered === true)).padStart(7)}`);
}
for (const r of rows.filter((r) => r.suggestion)) console.log(`  ${r.set} ${r.model}: "${r.suggestion}"  vs  ${JSON.stringify(r.options)}`);
if (out) await Bun.write(out, JSON.stringify(rows, null, 2) + "\n");
live.close();
process.exit(0);
