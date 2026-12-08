#!/usr/bin/env bun
// The ear: local speech-to-text for t3ven-realities. See docs/EAR.md.
//
//   bun ear/main.ts [--host 127.0.0.1] [--port 8765] [--engine parakeet] [--threads 2] [--silence-ms 2000] [--hotwords]
//
// --engine picks the model that writes the final text, one of FINALS in ear/engine.ts.
// --host 0.0.0.0 or a tailnet address exposes it beyond this machine. The secret is EAR_SECRET,
// or a random one the ear keeps in its cache directory. The recorder page is at /record, and
// recordings land in ~/.local/share/t3ven-ear/corpus.
import { join } from "node:path";
import { parseArgs } from "node:util";
import { sherpaEngine } from "./engine.ts";
import { dataDir } from "./models.ts";
import { recordPage } from "./recordPage.ts";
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
  },
});

const secret = earSecret();
const engine = await sherpaEngine({ engine: values.engine, threads: Number(values.threads), silenceMs: Number(values["silence-ms"]), hotwordScore: values.hotwords ? 2 : 0 });
const server = serveEar({ hostname: values.host, port: Number(values.port), secret, engine, corpusDir: join(dataDir(), "corpus"), recordPage: await recordPage() });
console.log(`ear: ${values.engine} listening on ws://${server.hostname}:${server.port}, recorder at http://${server.hostname}:${server.port}/record`);
console.log(`ear: secret ${process.env.EAR_SECRET ? "from EAR_SECRET" : `in ${secretFile()}`}`);
