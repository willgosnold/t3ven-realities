#!/usr/bin/env bun
// The hourly correction probe (deploy/systemd/t3ven-correction-probe.timer): a few corrections
// through the same reviser the ear runs, on the model and effort the ear's settings name, counted
// as source "probe" in the ear's timing folder (ear/corrections.ts). The operator has few real takes
// yet, so this keeps the numbers coming. The sentences are the public ones the recorder reads
// (src/labs/ear/sentences.ts), as a synthetic voice is told to say them, with the session they
// belong to. It calls the reviser directly, so the lexicon learns nothing from it, and it prints
// times only.
//
//   bun ear/correction-probe.ts [--sentences 3] [--idle-s 60]
//
// Each correction waits --idle-s after the process before it was started, as a take a minute after
// the last one would. EAR_SETTINGS moves the settings file it reads, as for the ear.
import { join } from "node:path";
import { parseArgs } from "node:util";
import { SENTENCES, SESSION } from "../src/labs/ear/sentences.ts";
import { vocabulary } from "../src/voice/vocabulary.ts";
import { timingDir, timingLog } from "./corrections.ts";
import { asWords } from "./hints.ts";
import { cacheDir } from "./models.ts";
import { claudeBin, claudeReviser } from "./revise.ts";
import { loadStored } from "./settings.ts";

const { values } = parseArgs({ options: { sentences: { type: "string", default: "3" }, "idle-s": { type: "string", default: "60" } } });
const n = Number(values.sentences);
const idleMs = Number(values["idle-s"]) * 1000;

const correction = loadStored(process.env.EAR_SETTINGS ?? join(cacheDir(), "settings.json")).correction;
if (correction.model === "off") {
  console.log("probe: correction is Off in the ear's settings, so nothing to time");
  process.exit(0);
}
const bin = claudeBin();
if (!bin) {
  console.error("probe: no claude CLI (set CLAUDE_BIN)");
  process.exit(1);
}

const context = { vocabulary: asWords(vocabulary(SESSION)), recent: SESSION.activity.slice(0, 18) };
const log = timingLog(join(timingDir(), "probe.json"), { using: () => correction });
const reviser = claudeReviser(bin, { ...correction, model: correction.model });
// A different few sentences each hour, so every one comes round within a day.
const first = Math.floor(Date.now() / 3_600_000) * n;
for (let i = 0; i < n; i++) {
  await Bun.sleep(idleMs);
  const s = SENTENCES[(first + i) % SENTENCES.length]!;
  const raw = s.say ?? s.text;
  const a = (await log.watch("probe", raw, reviser.revise(raw, context)))!;
  console.log(`probe: ${correction.model} at ${correction.effort} effort, ${a.ms} ms, ${a.outcome}`);
}
reviser.close();
