#!/usr/bin/env bun
// The ear: local speech-to-text for t3ven-realities. See docs/EAR.md.
//
//   bun ear/main.ts [--host 127.0.0.1] [--port 8765] [--engine parakeet] [--threads 2] [--silence-ms 2000] [--hotwords] [--no-revise]
//
// --engine picks the model that writes the final text, one of FINALS in ear/engine.ts, unless the
// phone page saved another in the ear's settings file, which wins. Sessions that ask get the final
// corrected through the Claude Code CLI (ear/revise.ts) by the model the settings name, Claude
// Haiku 5.5 at low effort by default, unless --no-revise or there is no CLI. EAR_SETTINGS moves
// the settings file, so an ear of your own on another port keeps its own.
// --host 0.0.0.0 or a tailnet address exposes it beyond this machine. The secret is EAR_SECRET,
// or a random one the ear keeps in its cache directory. The recorder page is at /record, and
// recordings land in ~/.local/share/t3ven-ear/corpus. The lexicon (scripts/lexicon.ts writes it)
// is read from the same directory and served at /lexicon. Each recording teaches it as it lands,
// and on start the ear learns from any recording it has not yet heard (ear/learn.ts). How long each
// correction took is counted in correction-timing/ beside them and served at /v1/corrections.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { FINALS, sherpaEngine } from "./engine.ts";
import { english } from "./english.ts";
import { learnCorpus } from "./learn.ts";
import { lexiconStore } from "./lexicon.ts";
import { cacheDir, dataDir } from "./models.ts";
import { recordPage } from "./recordPage.ts";
import { claudeBin, CLAUDE_MODEL_IDS, switchableReviser } from "./revise.ts";
import { earSettings, loadStored } from "./settings.ts";
import { earSecret, secretFile } from "./secret.ts";
import { loadTrust } from "../tailnet/trust.ts";
import { serveEar } from "./serve.ts";
import { timingDir, timingLog } from "./corrections.ts";

const { values } = parseArgs({
  options: {
    host: { type: "string", default: "127.0.0.1" },
    port: { type: "string", default: "8765" },
    engine: { type: "string", default: "parakeet" },
    threads: { type: "string", default: "2" },
    "silence-ms": { type: "string", default: "2000" },
    hotwords: { type: "boolean", default: false },
    "no-revise": { type: "boolean", default: false },
  },
});

const secret = earSecret();
const settingsFile = process.env.EAR_SETTINGS ?? join(cacheDir(), "settings.json");
const stored = loadStored(settingsFile);
/** Engines whose model is on disk, so a pick on the phone never starts a download. */
const installed = Object.keys(FINALS).filter((k) => existsSync(join(cacheDir(), FINALS[k]!.model)));
const running = stored.engine && installed.includes(stored.engine) ? stored.engine : values.engine;
const engine = await sherpaEngine({ engine: running, threads: Number(values.threads), silenceMs: Number(values["silence-ms"]), hotwordScore: values.hotwords ? 2 : 0 });
const bin = values["no-revise"] ? null : claudeBin();
const reviser = switchableReviser(bin, stored.correction);
const settings = earSettings({ file: settingsFile, reviser, running, installed: installed.includes(running) ? installed : [...installed, running] });
const words = await english().catch((e: unknown) => {
  console.error(`ear: no English word list, so the voice teaches no aliases: ${e instanceof Error ? e.message : String(e)}`);
  return null;
});
const corpusDir = join(dataDir(), "corpus");
const lexicon = lexiconStore(dataDir(), { engine: running, english: words });
const timings = { log: timingLog(join(timingDir(), "ear.json"), { using: () => (reviser.on() ? reviser.current() : null) }), dir: timingDir() };
const server = serveEar({ hostname: values.host, port: Number(values.port), secret, engine, reviser, settings, corpusDir, recordPage: await recordPage(), lexicon, timings, trust: loadTrust() });
console.log(`ear: listening on ws://${server.hostname}:${server.port} with ${running}, recorder at http://${server.hostname}:${server.port}/record`);
const c = reviser.current();
console.log(`ear: corrections ${!bin ? (values["no-revise"] ? "off (--no-revise)" : "off, no claude CLI (set CLAUDE_BIN)") : c.model === "off" ? "off (settings)" : `by ${CLAUDE_MODEL_IDS[c.model]} at ${c.effort} effort through ${bin}`}; settings in ${settingsFile}`);
console.log(`ear: secret ${process.env.EAR_SECRET ? "from EAR_SECRET" : `in ${secretFile()}`}`);
const learning = performance.now();
learnCorpus(corpusDir, lexicon, (samples) => engine.final(samples, [])).then(
  (n) => console.log(`ear: learned from ${n} new recordings of your voice in ${((performance.now() - learning) / 1000).toFixed(1)} s`),
  (e: unknown) => console.error(`ear: could not learn from the recordings: ${e instanceof Error ? e.message : String(e)}`),
);
