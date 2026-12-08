#!/usr/bin/env bun
// Sends words through the app's own `say` effect and driver to the T3 server in .env.local, as
// the glasses will once voice lands. Fenced to this checkout's demo tag: T-3PO is the demo-tagged
// one, made if missing, and a thread must carry the tag.
//
//   bun scripts/say.ts t3po "what is a rebase?"
//   bun scripts/say.ts thread <threadId> "also add a test"
//
// Prints the thread it reached and the word the strip would show (Steered, Started, Queued).
import type { EvenAppBridge } from "@evenrealities/even_hub_sdk";
import { createDrivers, run } from "../src/app/drivers.ts";
import type { Streams } from "../src/app/events.ts";
import type { Destination } from "../src/hud/state.ts";
import { findT3po, T3PO_NAME } from "../src/t3po/t3po.ts";
import { connectLive } from "./lib/live.ts";
import { demoTag } from "./lib/tag.ts";

const [kind, ...rest] = process.argv.slice(2);
const live = await connectLive();
const tagged = () => [...live.shell.values()].filter((t) => t.title.startsWith(demoTag()));
const t3poName = `${demoTag()}: ${T3PO_NAME}`;

let to: Destination;
let text: string;
if (kind === "t3po") {
  to = { kind: "t3po" };
  text = rest.join(" ");
} else if (kind === "thread") {
  const [threadId = "", ...words] = rest;
  if (!tagged().some((t) => t.id === threadId)) throw new Error(`fence: ${threadId} is not a live thread titled "${demoTag()}..."`);
  to = { kind: "thread", threadId };
  text = words.join(" ");
} else throw new Error('usage: say.ts t3po "<words>" | say.ts thread <threadId> "<words>"');
if (!text.trim()) throw new Error("say what?");

const notice = new Promise<string>((resolve) => {
  const drivers = createDrivers({
    autoSend: false,
    bridge: {} as EvenAppBridge,
    client: live.client,
    dispatch: (msg) => msg.type === "notice" && resolve(msg.text),
    ear: null,
    log: (msg) => console.error(msg),
    mic: async () => false,
    streams: {} as Streams,
    threads: tagged,
    t3poName,
    transcriber: () => {
      throw new Error("say.ts sends text, it does not listen");
    },
  });
  run(drivers, { type: "say", to, text });
});
const word = await Promise.race([notice, new Promise<string>((r) => setTimeout(() => r("(no notice in 20 s)"), 20_000))]);
await new Promise((r) => setTimeout(r, 1000));
const reached = to.kind === "thread" ? to.threadId : findT3po(tagged(), t3poName)?.id;
console.log(`${word} -> ${reached ?? "?"}`);
live.close();
process.exit(0);
