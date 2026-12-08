#!/usr/bin/env bun
// The ear: local speech-to-text for t3ven-realities. See docs/EAR.md.
//
//   bun ear/main.ts [--host 127.0.0.1] [--port 8765] [--engine parakeet] [--threads 2] [--silence-ms 2000] [--hotwords] [--no-revise]
//
// --engine picks the model that writes the final text, one of FINALS in ear/engine.ts. Sessions
// that ask get the final corrected by Claude Haiku through the Claude Code CLI (ear/revise.ts),
// unless --no-revise or there is no CLI.
// --host 0.0.0.0 or a tailnet address exposes it beyond this machine. The secret is EAR_SECRET,
// or a random one the ear keeps in its cache directory. The recorder page is at /record, and
// recordings land in ~/.local/share/t3ven-ear/corpus. The lexicon (scripts/lexicon.ts writes it)
// is read from the same directory and served at /lexicon.
import { join } from "node:path";
import { parseArgs } from "node:util";
import { sherpaEngine } from "./engine.ts";
import { lexiconStore } from "./lexicon.ts";
import { dataDir } from "./models.ts";
import { recordPage } from "./recordPage.ts";
import { claudeBin, claudeReviser, REVISER_MODEL } from "./revise.ts";
import { earSecret, secretFile } from "./secret.ts";
import { serveEar } from "./serve.ts";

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
const engine = await sherpaEngine({ engine: values.engine, threads: Number(values.threads), silenceMs: Number(values["silence-ms"]), hotwordScore: values.hotwords ? 2 : 0 });
const bin = values["no-revise"] ? null : claudeBin();
const reviser = bin ? claudeReviser(bin) : undefined;
const server = serveEar({ hostname: values.host, port: Number(values.port), secret, engine, reviser, corpusDir: join(dataDir(), "corpus"), recordPage: await recordPage(), lexicon: lexiconStore(dataDir()) });
console.log(`ear: listening on ws://${server.hostname}:${server.port} with ${values.engine}, recorder at http://${server.hostname}:${server.port}/record`);
console.log(`ear: corrections ${reviser ? `by ${REVISER_MODEL} through ${bin}` : values["no-revise"] ? "off" : "off, no claude CLI (set CLAUDE_BIN)"}`);
console.log(`ear: secret ${process.env.EAR_SECRET ? "from EAR_SECRET" : `in ${secretFile()}`}`);
