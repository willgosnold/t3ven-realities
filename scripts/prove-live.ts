#!/usr/bin/env bun
// Proves every command against the live T3 server, on demo threads this script launches.
// Each proof prints what it sent and what the thread then showed.
//
//   bun scripts/prove-live.ts [steer queue interrupt approval question unseen settle]
import { answerQuestion, archiveThread, interrupt, markUnread, markVisited, respondToApproval, settleThread } from "../src/t3/commands.ts";
import { decodeThread } from "../src/t3/decode.ts";
import type { ThreadFeed } from "../src/t3/types.ts";
import { connectLive, describeFeed, type Live } from "./lib/live.ts";

const STEPS = "Run these shell commands one at a time, each as its own tool call, waiting for each to finish: " +
  ["one", "two", "three", "four", "five", "six"].map((s) => `\`sleep 4; echo step ${s}\``).join(", ") +
  ". After all six, reply with the word DONE.";
const running = (f: ThreadFeed) => f.status === "running" && f.activity.some((a) => a.label.startsWith("Run: sleep"));
const finished = (f: ThreadFeed) => !f.activeRunId && f.status !== "idle" && f.reply !== null && !f.reply.streaming;

type Proof = (live: Live, log: (line: string) => void) => Promise<void>;

const proofs: Record<string, Proof> = {
  async steer(live, log) {
    const id = await live.launchDemo("steer", STEPS);
    log(`launched ${id}`);
    log(describeFeed(await live.waitFeed(id, running)));
    const sent = await live.client.sendMessage({ threadId: id, text: "Change of plan: run no more steps. Reply with exactly the word PINEAPPLE." });
    log(`sendMessage(auto) -> ${sent.delivery}`);
    const done = await live.waitFeed(id, finished, 120_000);
    log(describeFeed(done));
    log(`steps run: ${done.activity.filter((a) => a.label.startsWith("Run: sleep")).length} of 6; reply has PINEAPPLE: ${done.reply?.text.includes("PINEAPPLE")}`);
    await live.client.run(settleThread(id));
    const row = await live.waitShell(id, (t) => t.settledAt !== null);
    log(`settleThread -> shell settledAt ${row.settledAt}`);
  },

  async queue(live, log) {
    const id = await live.launchDemo("queue", STEPS);
    log(`launched ${id}`);
    await live.waitFeed(id, running);
    const sent = await live.client.sendMessage({ threadId: id, text: "Afterwards, reply with the word QUEUED.", mode: "queue" });
    log(`sendMessage(queue) -> ${sent.delivery}`);
    const queued = await live.waitFeed(id, (f) => f.records.runs.some((r) => r.status === "queued"));
    log(`runs: ${queued.records.runs.map((r) => `${r.ordinal}:${r.status}`).join(" ")}`);
    await live.client.run(interrupt(id));
    log("interrupt (thread.stop) sent");
    const stopped = await live.waitFeed(id, (f) => !f.activeRunId, 60_000);
    log(describeFeed(stopped));
    log(`runs: ${stopped.records.runs.map((r) => `${r.ordinal}:${r.status}`).join(" ")}; feed.queued ${stopped.queued}`);
    await live.client.run(archiveThread(id));
    await live.waitGone(id);
    const archive = (await live.client.request("orchestration.getArchivedShellSnapshot", {})) as { threads: unknown[] };
    const row = archive.threads.map(decodeThread).find((t) => t?.id === id);
    log(`archiveThread -> left the active shell; archived shell has it with archivedAt ${row?.archivedAt}`);
  },

  async approval(live, log) {
    const id = await live.launchDemo(
      "approval",
      "Create a file named g2-demo.txt containing the word hello, using your file write tool. Then say done.",
      "approval-required",
    );
    log(`launched ${id}`);
    const asking = await live.waitFeed(id, (f) => f.pending?.kind === "approval");
    log(describeFeed(asking));
    await live.client.run(respondToApproval(id, asking.pending!.id, "accept"));
    log("respondToApproval(accept) sent");
    log(describeFeed(await live.waitFeed(id, (f) => f.pending === null && finished(f))));
  },

  async question(live, log) {
    const ask = "Use your AskUserQuestion tool to ask me one question: which color should the demo use, with the options Red and Blue. After I answer, reply with one sentence naming my choice.";
    for (const [name, pick] of [["question-option", "option"], ["question-free-text", "free text"]] as const) {
      const id = await live.launchDemo(name, ask);
      log(`launched ${id}`);
      const asking = await live.waitFeed(id, (f) => f.pending?.kind === "question");
      log(describeFeed(asking));
      const p = asking.pending as Extract<ThreadFeed["pending"], { kind: "question" }>;
      const q = p.questions[0]!;
      const answer = pick === "option" ? q.options.find((o) => o.label === "Blue")!.value : "Green, the color of the glasses";
      await live.client.run(answerQuestion(id, p.id, { [q.id]: answer }));
      log(`answerQuestion(${pick}: ${JSON.stringify(answer)}) sent`);
      log(describeFeed(await live.waitFeed(id, (f) => f.pending === null && finished(f))));
    }
  },

  async unseen(live, log) {
    const id = await live.launchDemo("unseen", "Reply with the word READY.");
    log(`launched ${id}`);
    const fresh = await live.waitShell(id, () => true);
    await live.client.run(markVisited(id, fresh.updatedAt));
    log(`markVisited at launch -> lastVisitedAt ${(await live.waitShell(id, (t) => t.lastVisitedAt != null)).lastVisitedAt}`);
    const done = await live.waitShell(id, (t) => t.unseen === "finished", 90_000);
    log(`run finished -> status ${done.status}, unseen ${done.unseen}`);
    await live.client.run(markVisited(id, done.updatedAt));
    const seen = await live.waitShell(id, (t) => t.unseen == null);
    log(`markVisited(${done.updatedAt}) -> lastVisitedAt ${seen.lastVisitedAt}, unseen ${seen.unseen}`);
    await live.client.run(markUnread(id));
    const again = await live.waitShell(id, (t) => t.unseen === "finished");
    log(`markUnread -> lastVisitedAt ${again.lastVisitedAt}, unseen ${again.unseen}`);
  },

  async projects(live, log) {
    const projects = await live.client.listProjects();
    const demo = projects.find((p) => p.id === process.env.T3VEN_DEMO_PROJECT);
    log(`listProjects -> ${projects.length} projects; demo project ${demo ? `"${demo.title}"` : "missing"}`);
  },
};

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(proofs);
const live = await connectLive();
let failed = false;
await Promise.all(
  names.map(async (name) => {
    const proof = proofs[name];
    if (!proof) throw new Error(`unknown proof "${name}"; one of ${Object.keys(proofs).join(", ")}`);
    const lines: string[] = [];
    try {
      await proof(live, (l) => lines.push(l));
    } catch (e) {
      failed = true;
      lines.push(`FAILED: ${String(e)}`);
    }
    console.log(`== ${name}\n${lines.join("\n")}\n`);
  }),
);
live.close();
process.exit(failed ? 1 : 0);
