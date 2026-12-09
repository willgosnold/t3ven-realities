#!/usr/bin/env bun
// Runs the digest service against T3, found as tailnet/origin.ts says, with the read-only session in
// VITE_T3_TOKEN. With T3VEN_HUB_TOKEN, a session on that T3 that may list its links and ask for a
// credential (tailnet/fleet.ts), it digests every linked machine's threads too, on read-only
// sessions it keeps in digest-machines.json beside the settings. A dev checkout digests only its
// demo threads; T3VEN_DIGEST_ALL=1 (the service) lifts that. See docs/DIGEST.md.
//
//   bun digest/main.ts [--port 8794] [--stub]
//
// --stub writes digests with a deterministic stand-in instead of the Claude Code CLI, for journeys.
// The operator's model choice lives in ~/.config/t3ven/digest.json (DIGEST_SETTINGS overrides), and
// the digests outlive a restart in digests.json beside it.
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { claudeBin } from "../ear/revise.ts";
import { demoTag } from "../scripts/lib/tag.ts";
import { DIGEST_DEFAULT_MODEL } from "../src/digest/client.ts";
import { claudeSummarize, stubSummarize, type Summarize } from "./model.ts";
import { startDigest } from "./service.ts";
import { loadTrust } from "../tailnet/trust.ts";
import { tokenHub } from "../tailnet/fleet.ts";
import { t3Origin } from "../tailnet/origin.ts";

const { values } = parseArgs({
  options: {
    host: { type: "string", default: process.env.DIGEST_HOST ?? "127.0.0.1" },
    port: { type: "string", default: process.env.DIGEST_PORT ?? "8794" },
    stub: { type: "boolean", default: false },
  },
});

const t3 = t3Origin();
const token = process.env.VITE_T3_TOKEN;
if (!token) throw new Error("Need VITE_T3_TOKEN.");
const all = process.env.T3VEN_DIGEST_ALL === "1";
const only = all ? "" : demoTag();
const config = process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config");
const cache = process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache");

let summarize: Summarize = stubSummarize;
let how = "a deterministic stub";
if (!values.stub) {
  const bin = claudeBin();
  if (!bin) {
    console.error("digest: no Claude Code CLI (set CLAUDE_BIN); model digests fail until there is one, free ones still come");
    summarize = () => Promise.reject(new Error("no claude CLI"));
    how = "no CLI";
  } else {
    summarize = claudeSummarize(bin, join(cache, "t3ven-digest", "cwd"));
    how = bin;
  }
}

const settingsFile = process.env.DIGEST_SETTINGS ?? join(config, "t3ven", "digest.json");
const hubToken = process.env.T3VEN_HUB_TOKEN;
if (!hubToken) console.error("digest: no T3VEN_HUB_TOKEN, so only this T3's threads are digested; scripts/services.sh install issues one");
const service = startDigest({
  t3: { origin: t3.origin, token },
  ...(hubToken && {
    machines: {
      hub: tokenHub(t3.origin, hubToken, console.error),
      file: join(dirname(settingsFile), "digest-machines.json"),
      ...(process.env.T3VEN_MACHINES_REFRESH_MS && { refreshMs: Number(process.env.T3VEN_MACHINES_REFRESH_MS) }),
    },
  }),
  host: values.host,
  port: Number(values.port),
  only,
  summarize,
  settingsFile,
  // Beside the settings, so a journey's service with its own settings never writes the deployed digests.
  digestsFile: join(dirname(settingsFile), "digests.json"),
  defaultModel: DIGEST_DEFAULT_MODEL,
  trust: loadTrust(console.error),
});
console.error(`digest on ${service.url}: T3 from ${t3.from}; ${only ? `threads titled "${only}..."` : "all threads"}; model ${service.status().model} through ${how}`);
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => (service.stop(), process.exit(0)));
