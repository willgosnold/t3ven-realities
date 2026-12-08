#!/usr/bin/env bun
// How many of the live server's threads carry each fact the HUD shows? Read-only: one shell
// snapshot through the app's own decoder, then counts. Prints no titles, numbers or text.
//
//   bun scripts/measure-facts.ts
import { connectT3 } from "../src/t3/client.ts";
import type { ThreadShell } from "../src/t3/types.ts";
import { factRows, factsLine } from "../src/hud/facts.ts";
import { grid } from "../src/hud/page.ts";
import { G2 } from "../src/surface/profile.ts";
import { deck, emptyShell } from "../src/hud/shell.ts";
import { initialState } from "../src/hud/state.ts";

const threads = await new Promise<ThreadShell[]>((resolve, reject) => {
  const got: ThreadShell[] = [];
  const timer = setTimeout(() => reject(new Error("no snapshot in 20 s")), 20_000);
  const client = connectT3({
    origin: process.env.VITE_T3_ORIGIN!,
    token: process.env.VITE_T3_TOKEN!,
    onStatus() {},
    onShellItems(items) {
      for (const i of items) {
        if (i.kind === "snapshot" && !i.enrichment) got.push(...i.threads);
        if (i.kind === "synchronized") {
          clearTimeout(timer);
          client.close();
          resolve(got);
        }
      }
    },
  });
});

const shell = { ...emptyShell(), sequence: 1, threads: new Map(threads.map((t) => [t.id, t])) };
const onDeck = deck({ ...initialState(), shell, now: Date.now() });

function count(label: string, ts: ThreadShell[]) {
  const n = (f: (t: ThreadShell) => boolean) => ts.filter(f).length;
  const pr = (t: ThreadShell) => t.pullRequest;
  console.log(`\n${label}: ${ts.length} threads`);
  const rows: [string, number][] = [
    ["a PR", n((t) => !!pr(t))],
    ["  open", n((t) => pr(t)?.state === "open")],
    ["  draft", n((t) => pr(t)?.state === "draft")],
    ["  merged", n((t) => pr(t)?.state === "merged")],
    ["  closed", n((t) => pr(t)?.state === "closed")],
    ["  not read yet", n((t) => !!pr(t) && pr(t)!.state === null)],
    ["checks passing", n((t) => pr(t)?.checks === "passing")],
    ["checks failing", n((t) => pr(t)?.checks === "failing")],
    ["checks running", n((t) => pr(t)?.checks === "pending")],
    ["lines added or removed", n((t) => !!pr(t)?.diff && pr(t)!.diff!.additions + pr(t)!.diff!.deletions > 0)],
    ["files changed", n((t) => !!pr(t)?.diff?.files)],
    ["a facts line", n((t) => factsLine(t, grid(G2).body.width) !== null)],
    ["menu: Merge it", n((t) => factRows(t).includes("Merge it"))],
    ["menu: Fix the checks", n((t) => factRows(t).includes("Fix the checks"))],
  ];
  for (const [what, k] of rows) console.log(`  ${String(k).padStart(4)}  ${what}`);
}

count("All threads in the shell", threads);
count("Cards on Now", onDeck);
