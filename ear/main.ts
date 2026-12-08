#!/usr/bin/env bun
// The ear: local speech-to-text for t3ven-realities. See docs/EAR.md.
//
//   bun ear/main.ts [--host 127.0.0.1] [--port 8765] [--threads 2] [--silence-ms 2000] [--hotwords]
//
// --host 0.0.0.0 or a tailnet address exposes it beyond this machine. The secret is EAR_SECRET,
// or a random one the ear keeps in its cache directory.
import { parseArgs } from "node:util";
import { sherpaEngine } from "./engine.ts";
import { earSecret, secretFile } from "./secret.ts";
import { serveEar } from "./serve.ts";

const { values } = parseArgs({
  options: {
    host: { type: "string", default: "127.0.0.1" },
    port: { type: "string", default: "8765" },
    threads: { type: "string", default: "2" },
    "silence-ms": { type: "string", default: "2000" },
    hotwords: { type: "boolean", default: false },
  },
});

const secret = earSecret();
const engine = await sherpaEngine({ threads: Number(values.threads), silenceMs: Number(values["silence-ms"]), hotwordScore: values.hotwords ? 2 : 0 });
const server = serveEar({ hostname: values.host, port: Number(values.port), secret, engine });
console.log(`ear: listening on ws://${server.hostname}:${server.port}`);
console.log(`ear: secret ${process.env.EAR_SECRET ? "from EAR_SECRET" : `in ${secretFile()}`}`);
