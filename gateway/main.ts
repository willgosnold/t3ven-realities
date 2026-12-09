#!/usr/bin/env bun
// Runs the phone gateway against T3, found as tailnet/origin.ts says, with the session in VITE_T3_TOKEN.
// A dev checkout sees and touches only its demo threads; T3VEN_GATEWAY_ALL=1 (the service) lifts that.
// With T3VEN_HUB_TOKEN (scripts/services.sh), it also reaches every machine bob's T3 links to.
//
//   bun gateway/main.ts                 # 127.0.0.1:8793, secret in ~/.config/t3ven/gateway-secret
//   bun gateway/pair.ts <public url>    # the link and QR the phone pairs with
import { T3PO_NAME } from "../src/t3po/t3po.ts";
import { demoTag } from "../scripts/lib/tag.ts";
import { startGateway } from "./gateway.ts";
import { gatewaySecret, secretFile } from "./secret.ts";
import { wakeFile } from "./wake.ts";
import { loadTrust } from "../tailnet/trust.ts";
import { tokenHub } from "../tailnet/fleet.ts";
import { t3Origin } from "../tailnet/origin.ts";
import { dirname, join } from "node:path";

const t3 = t3Origin();
const token = process.env.VITE_T3_TOKEN;
if (!token) throw new Error("Need VITE_T3_TOKEN.");
const all = process.env.T3VEN_GATEWAY_ALL === "1";
const only = all ? "" : demoTag();
const hubToken = process.env.T3VEN_HUB_TOKEN;
if (!hubToken) console.error("gateway: no T3VEN_HUB_TOKEN, so only this T3's threads; scripts/services.sh install issues one");

const gateway = startGateway({
  t3: { origin: t3.origin, token },
  secret: gatewaySecret(),
  trust: loadTrust(console.error),
  host: process.env.GATEWAY_HOST ?? "127.0.0.1",
  port: Number(process.env.GATEWAY_PORT ?? 8793),
  only,
  t3poName: all ? T3PO_NAME : `${only}: ${T3PO_NAME}`,
  // The digest service checks the caller's T3 token; the gateway's own reads threads.
  digest: { url: process.env.DIGEST_URL ?? "http://127.0.0.1:8794", token },
  wakeFile: wakeFile(),
  ...(hubToken && { machines: { hub: tokenHub(t3.origin, hubToken, console.error), file: join(dirname(secretFile()), "gateway-machines.json") } }),
});
console.error(
  `gateway on ${gateway.url}: T3 from ${t3.from}; ${only ? `threads titled "${only}..."` : "all threads"}; ` +
    `secret in ${process.env.GATEWAY_SECRET ? "GATEWAY_SECRET" : secretFile()}`,
);
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => (gateway.stop(), process.exit(0)));
