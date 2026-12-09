#!/usr/bin/env bun
// Runs the phone gateway against the T3 server in VITE_T3_ORIGIN, with the session in VITE_T3_TOKEN.
// A dev checkout sees and touches only its demo threads; T3VEN_GATEWAY_ALL=1 (the service) lifts that.
// The service also reaches every machine bob's T3 links to, on a session the t3 CLI issues it.
//
//   bun gateway/main.ts                 # 127.0.0.1:8793, secret in ~/.config/t3ven/gateway-secret
//   bun gateway/pair.ts <public url>    # the link and QR the phone pairs with
import { T3PO_NAME } from "../src/t3po/t3po.ts";
import { demoTag } from "../scripts/lib/tag.ts";
import { startGateway } from "./gateway.ts";
import { gatewaySecret, secretFile } from "./secret.ts";
import { wakeFile } from "./wake.ts";
import { loadTrust } from "../tailnet/trust.ts";
import { HUB_SCOPES, t3Hub } from "../tailnet/machines.ts";
import { t3Issue } from "../tailnet/session.ts";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Store } from "../src/config/session.ts";

/** The sessions on the other machines, beside the secret and as private as it. */
function fileStore(file: string): Store {
  const read = (): Record<string, string> => (existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, string>) : {});
  return {
    get: async (key) => read()[key] ?? null,
    set: async (key, value) => writeFileSync(file, JSON.stringify({ ...read(), [key]: value }), { mode: 0o600 }),
  };
}

const origin = process.env.VITE_T3_ORIGIN;
const token = process.env.VITE_T3_TOKEN;
if (!origin || !token) throw new Error("Need VITE_T3_ORIGIN and VITE_T3_TOKEN.");
const all = process.env.T3VEN_GATEWAY_ALL === "1";
const only = all ? "" : demoTag();

const gateway = startGateway({
  t3: { origin, token },
  secret: gatewaySecret(),
  trust: loadTrust(console.error),
  host: process.env.GATEWAY_HOST ?? "127.0.0.1",
  port: Number(process.env.GATEWAY_PORT ?? 8793),
  only,
  t3poName: all ? T3PO_NAME : `${only}: ${T3PO_NAME}`,
  // The digest service checks the caller's T3 token; the gateway's own reads threads.
  digest: { url: process.env.DIGEST_URL ?? "http://127.0.0.1:8794", token },
  wakeFile: wakeFile(),
  // Only the service: a dev checkout never issues a session on the operator's T3.
  ...(all && { hub: t3Hub({ origin, issue: t3Issue("30d", undefined, HUB_SCOPES), log: console.error }), machinesStore: fileStore(join(dirname(secretFile()), "gateway-machines.json")) }),
});
console.error(
  `gateway on ${gateway.url}: ${only ? `threads titled "${only}..."` : "all threads"}; ` +
    `secret in ${process.env.GATEWAY_SECRET ? "GATEWAY_SECRET" : secretFile()}`,
);
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => (gateway.stop(), process.exit(0)));
