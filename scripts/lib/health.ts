#!/usr/bin/env bun
// One service's hold on T3 as one line, from the body of its GET .../v1/status on stdin, for
// `scripts/services.sh status` and `scripts/deploy.sh`. Exits 0 when the service holds T3, 1 when
// it does not or nothing came.
//
//   curl -fsS http://127.0.0.1:8794/v1/status | bun scripts/lib/health.ts
import { decodeT3Status } from "../../src/config/services.ts";

const ago = (ms: number) => (ms < 90_000 ? `${Math.round(ms / 1000)} s` : ms < 90 * 60_000 ? `${Math.round(ms / 60_000)} min` : `${Math.round(ms / 3_600_000)} h`);

const text = (await Bun.stdin.text()).trim();
let body: unknown = null;
try {
  body = text ? JSON.parse(text) : null;
} catch {}
const s = decodeT3Status(body);
if (!text) console.log("does not answer");
else if (!s) console.log("answers, but says nothing of T3");
else if (s.t3 === "live") console.log(`answers; holds T3 (for ${ago(s.t3ForMs)})`);
else console.log(`answers; has NO T3 for ${ago(s.t3ForMs)}${s.t3Problem ? `: ${s.t3Problem.kind}: ${s.t3Problem.detail}` : ", still trying"}`);
process.exit(s?.t3 === "live" ? 0 : 1);
