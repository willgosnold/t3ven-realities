#!/usr/bin/env bun
// Demo threads on the live T3 server. Every thread this launches is titled with this checkout's
// demo tag (scripts/lib/tag.ts) and runs in the demo project from .env.local, so the dev HUD
// shows it and nothing else.
//
//   bun scripts/demo.ts launch question|finished|long-reply|busy|approval
//   bun scripts/demo.ts show <threadId>        # the thread's feed, once
//   bun scripts/demo.ts cleanup                # stop and archive every thread with this tag
import { archiveThread, interrupt, markVisited } from "../src/t3/commands.ts";
import type { RuntimeMode } from "../src/t3/commands.ts";
import { connectLive, describeFeed } from "./lib/live.ts";
import { demoTag } from "./lib/tag.ts";

const DEMOS: Record<string, { text: string; mode?: RuntimeMode; visit?: boolean }> = {
  question: {
    text: "Use your AskUserQuestion tool to ask me one question: which color should the demo use, with the options Red and Blue. After I answer, reply with one sentence naming my choice.",
  },
  // Visited at launch, so T3 Code counts its completion as finished and unseen.
  finished: { text: "Reply with a HUD: block of two short lines saying the demo finished.", visit: true },
  "long-reply": { text: "Without using any tools, write about 900 words on why small screens need short status lines. Plain prose, six paragraphs." },
  busy: {
    text: "Run these shell commands one at a time, each as its own tool call: " +
      Array.from({ length: 8 }, (_, i) => `\`sleep 5; echo step ${i + 1}\``).join(", ") + ". Then reply DONE.",
  },
  approval: {
    text: "Create a file named g2-demo.txt containing the word hello, using your file write tool. Then say done.",
    mode: "approval-required",
  },
};

const [cmd, arg] = process.argv.slice(2);
const live = await connectLive();

if (cmd === "launch") {
  const demo = DEMOS[arg ?? ""];
  if (!demo) throw new Error(`usage: demo.ts launch ${Object.keys(DEMOS).join("|")}`);
  const id = await live.launchDemo(arg!, demo.text, demo.mode);
  if (demo.visit) await live.client.run(markVisited(id, (await live.waitShell(id, () => true)).updatedAt));
  console.log(id);
} else if (cmd === "show") {
  if (!arg) throw new Error("usage: demo.ts show <threadId>");
  console.log(describeFeed(await live.client.readThread(arg)));
} else if (cmd === "cleanup") {
  const tag = demoTag();
  const mine = [...live.shell.values()].filter((t) => t.title.startsWith(tag));
  for (const t of mine) {
    if (["preparing", "queued", "starting", "running", "waiting"].includes(t.status)) await live.client.run(interrupt(t.id));
    await live.client.run(archiveThread(t.id));
    await live.waitGone(t.id);
    console.log(`archived ${t.title}`);
  }
  console.log(`${mine.length} demo threads archived`);
} else {
  throw new Error("usage: demo.ts launch <name> | show <threadId> | cleanup");
}
live.close();
process.exit(0);
