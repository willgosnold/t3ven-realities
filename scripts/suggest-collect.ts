#!/usr/bin/env bun
// Collects T3 Code's prompt suggestions from live demo threads that end in different ways, and
// optionally sends each suggestion back, the way a tap on the glasses would, to collect the next.
// Needs the Labs setting "Suggest next prompt" (promptSuggestionsEnabled) on the server.
//
//   bun scripts/suggest-collect.ts [--chain] [--out /tmp/suggestions.json] [scenario...]
//
// Prints one row per suggestion: scenario, turn, bytes, delay after the run ended, text.
import { withHudSuffix } from "../src/t3po/hud.ts";
import { suggestionFor } from "../src/t3/suggestion.ts";
import type { Suggestion, ThreadId, ThreadShell } from "../src/t3/types.ts";
import { connectLive, withTimeout, type Live } from "./lib/live.ts";

const SCENARIOS: Record<string, string> = {
  finished:
    "Create add.js exporting add(a, b), and add.test.js that checks add(2, 3) === 5 with node:test. Run `node --test add.test.js` and report.",
  failure:
    "Create mul.js exporting mul(a, b) that returns a * b, and mul.test.js asserting mul(2, 3) === 7 with node:test. Run `node --test mul.test.js` once. Do not change anything after it runs. Report the result.",
  "half-done":
    "We are adding a small CLI here in four steps: 1) cli.js that prints a usage line, 2) a --version flag, 3) a --help flag, 4) a README. Do step 1 only, then stop and list what is left.",
  question:
    "I want a config file for this folder. Do not use any question tool. Ask me in one plain sentence whether I want JSON or YAML, then stop.",
  explain: "Without changing anything, look at the files in this folder and describe them in three sentences.",
  plan: "Without editing any file, propose a short plan to add input validation to the functions in this folder. Do not carry it out.",
};

const TERMINAL = new Set(["completed", "failed", "interrupted", "cancelled"]);
const RUN_MS = 5 * 60_000;
const SUGGESTION_MS = 60_000;

interface Sample {
  scenario: string;
  turn: number;
  status: string;
  sent: string;
  suggestion: string | null;
  bytes: number | null;
  delayMs: number | null;
  replyTail: string;
}

const args = process.argv.slice(2);
const chain = args.includes("--chain");
const outAt = args.indexOf("--out");
const out = outAt >= 0 ? args[outAt + 1] : undefined;
const names = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--out");
const picked = names.length ? names : Object.keys(SCENARIOS);
for (const n of picked) if (!SCENARIOS[n]) throw new Error(`unknown scenario ${n}; one of ${Object.keys(SCENARIOS).join(", ")}`);

const live = await connectLive();
const settings = (await live.client.request("server.getSettings", {})) as { promptSuggestionsEnabled?: boolean };
if (settings.promptSuggestionsEnabled !== true) console.warn("promptSuggestionsEnabled is off: expect no suggestions");

/** Every suggestion the server sends for a thread, with when it arrived. */
function watch(threadId: ThreadId) {
  const seen: { at: number; s: Suggestion }[] = [];
  live.client.subscribeSuggestion(threadId, (s) => s && seen.push({ at: Date.now(), s }));
  return seen;
}

/** Waits for the run after `afterRunId` to end, then for a suggestion from it. */
async function turn(l: Live, threadId: ThreadId, seen: { at: number; s: Suggestion }[], afterRunId: string | null) {
  const t: ThreadShell = await l.waitShell(
    threadId,
    (x) => !!x.latestRunId && x.latestRunId !== afterRunId && TERMINAL.has(x.status) && !!x.latestRunCompletedAt,
    RUN_MS,
  );
  const ended = Date.parse(t.latestRunCompletedAt!);
  const hit = await withTimeout(
    new Promise<{ at: number; s: Suggestion }>((resolve) => {
      const check = () => {
        const h = seen.find((x) => suggestionFor(l.shell.get(threadId) ?? t, x.s) !== null);
        if (h) resolve(h);
        else setTimeout(check, 250);
      };
      check();
    }),
    SUGGESTION_MS,
    "suggestion",
  ).catch(() => null);
  const feed = await l.client.readThread(threadId);
  return { t, hit, delayMs: hit ? hit.at - ended : null, replyTail: (feed.reply?.text ?? "").slice(-240) };
}

async function collect(name: string): Promise<Sample[]> {
  const text = SCENARIOS[name]!;
  const id = await live.launchDemo(`suggest ${name}`, text);
  const seen = watch(id);
  const samples: Sample[] = [];
  let sent = text;
  let after: string | null = null;
  for (let n = 1; n <= (chain ? 2 : 1); n++) {
    const r = await turn(live, id, seen, after);
    const suggestion = r.hit?.s.text ?? null;
    samples.push({
      scenario: name, turn: n, status: r.t.status, sent, suggestion,
      bytes: suggestion === null ? null : Buffer.byteLength(suggestion), delayMs: r.delayMs, replyTail: r.replyTail,
    });
    console.log(`${name} #${n} ${r.t.status} ${suggestion === null ? "none" : `${Buffer.byteLength(suggestion)}B ${r.delayMs}ms`} ${JSON.stringify(suggestion)}`);
    if (!suggestion) break;
    after = r.t.latestRunId ?? null;
    sent = suggestion;
    if (n < (chain ? 2 : 1)) await live.client.sendMessage({ threadId: id, text: withHudSuffix(suggestion) });
  }
  return samples;
}

const samples = (await Promise.all(picked.map((n) => collect(n).catch((e) => (console.error(`${n}: ${e}`), [] as Sample[]))))).flat();
if (out) await Bun.write(out, JSON.stringify(samples, null, 2) + "\n");
const got = samples.filter((s) => s.bytes !== null);
const fit = got.filter((s) => s.bytes! <= 63).length;
console.log(`\n${got.length}/${samples.length} turns had a suggestion; ${fit} fit one 63-byte row`);
live.close();
process.exit(0);
