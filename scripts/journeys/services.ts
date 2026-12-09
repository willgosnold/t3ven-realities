// T3 moves, and the services follow it with nobody in the loop. The notifier, the digest and the
// gateway run as on bob, each told only where T3 writes its runtime file. "bob's T3" is a second
// fake T3 the journey starts; it stops, and comes back on another port with the runtime file saying
// so, as T3 did on 2026-12-09. In between, the phone page names each service that lost T3, since
// when, and what to do. Afterwards each is live again in the same process, with one log line for
// the loss however many attempts failed. The page's own T3, the journey's fake, stands in for
// Tailscale Serve: it mounts the three services beside itself (--serve), as bob's HTTPS name does.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOST_AFTER_MS } from "../../src/config/services.ts";
import type { Driver, Journey } from "../lib/journey.ts";
import { repoRoot } from "../lib/tag.ts";

const port = () => 20_000 + Math.floor(Math.random() * 20_000);

type Status = { t3: string; t3ForMs: number; t3Problem: { kind: string; detail: string } | null };

async function statuses(urls: Record<string, string>): Promise<Record<string, Status | null>> {
  const out: Record<string, Status | null> = {};
  for (const [name, url] of Object.entries(urls)) out[name] = await fetch(url).then((r) => (r.ok ? (r.json() as Promise<Status>) : null), () => null);
  return out;
}

/** Waits until every service's status passes `ok`, and notes them. */
async function until(j: Driver, urls: Record<string, string>, ok: (s: Status) => boolean, what: string, ms: number) {
  const end = Date.now() + ms;
  for (;;) {
    const now = await statuses(urls);
    if (Object.values(now).every((s) => s && ok(s))) {
      j.note(`= every service ${what}: ${JSON.stringify(now)}`);
      return;
    }
    if (Date.now() > end) throw new Error(`not every service ${what} in ${ms} ms: ${JSON.stringify(now)}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

const lines = (name: string, re: RegExp) => readFileSync(join(repoRoot, `.sim/${name}.log`), "utf8").split("\n").filter((l) => re.test(l)).length;

export const services: Journey = {
  feature: "services",
  surface: "pocket",
  scenario: "finished",
  async run(j) {
    await j.see(/^1\/2 +done/);
    const work = mkdtempSync(join(tmpdir(), "t3ven-services-"));
    const runtime = join(work, "server-runtime.json");
    const [a, b, notifyPort, digestPort, gatewayPort] = [port(), port(), port(), port(), port()];
    const moveTo = (p: number) => {
      writeFileSync(runtime, JSON.stringify({ version: 1, origin: `http://127.0.0.1:${p}` }));
      j.note(`> T3's runtime file says http://127.0.0.1:${p}`);
    };

    moveTo(a);
    j.background("bob-t3", ["scripts/fake-t3.ts", "finished", "--port", String(a)], {});
    await j.logged("bob-t3", /on http:\/\/127\.0\.0\.1/);
    // As the units run them: T3 from its runtime file, never VITE_T3_ORIGIN. Their files stay in `work`.
    const env = { T3_RUNTIME_FILE: runtime, VITE_T3_TOKEN: "fake", XDG_CONFIG_HOME: work, NTFY_TOPIC: "" };
    j.background("svc-notify", ["scripts/notify-watch.ts"], { ...env, T3VEN_NOTIFY_ALL: "1", NOTIFY_PORT: String(notifyPort) });
    j.background("svc-digest", ["digest/main.ts", "--stub", "--port", String(digestPort)], { ...env, T3VEN_DIGEST_ALL: "1", DIGEST_SETTINGS: join(work, "digest.json") });
    j.background("svc-gateway", ["gateway/main.ts"], { ...env, T3VEN_GATEWAY_ALL: "1", GATEWAY_PORT: String(gatewayPort), GATEWAY_SECRET: "journey", DIGEST_URL: `http://127.0.0.1:${digestPort}` });
    writeFileSync(
      j.serveFile(),
      JSON.stringify({ "/even": `http://127.0.0.1:${notifyPort}`, "/digest": `http://127.0.0.1:${digestPort}`, "/t3po/v1/status": `http://127.0.0.1:${gatewayPort}` }),
    );
    const urls = { notifier: `http://127.0.0.1:${notifyPort}/v1/status`, digest: `http://127.0.0.1:${digestPort}/v1/status`, gateway: `http://127.0.0.1:${gatewayPort}/v1/status` };
    await until(j, urls, (s) => s.t3 === "live", "holds T3", 20_000);
    await j.tapPhone("Settings");
    await j.seePhone(/^(?![\s\S]*lost T3)[\s\S]*Settings/);
    await j.phoneShot("services-live");

    await j.stop("bob-t3");
    await until(j, urls, (s) => s.t3 !== "live" && s.t3Problem?.kind === "unreachable" && s.t3Problem.detail.startsWith(`http://127.0.0.1:${a}:`), "lost T3, unreachable at the old port", 20_000);
    // The page waits out a restart before it names anyone.
    await j.seePhone(/Services on 127\.0\.0\.1[\s\S]*The notifier lost T3 at[\s\S]*Nothing answers at T3's address\. No notifications reach the glasses or the phone\.[\s\S]*On 127\.0\.0\.1: check that T3 Code runs[\s\S]*The digest service lost T3 at[\s\S]*The Android gateway lost T3 at/i, LOST_AFTER_MS + 30_000);
    await j.phoneShot("services-lost");

    moveTo(b);
    j.background("bob-t3-moved", ["scripts/fake-t3.ts", "finished", "--port", String(b)], {});
    await j.logged("bob-t3-moved", /on http:\/\/127\.0\.0\.1/);
    await until(j, urls, (s) => s.t3 === "live" && s.t3Problem === null, "holds T3 again, at the new port", 30_000);
    for (const svc of ["svc-notify", "svc-digest", "svc-gateway"]) {
      const lost = lines(svc, /t3: cannot connect, unreachable: http:\/\/127\.0\.0\.1:\d+:/);
      const live = lines(svc, /t3: live/);
      const started = lines(svc, /T3 from T3's runtime file/);
      j.note(`= ${svc}: started once (${started}), found T3 twice (${live}), said why it could not connect ${lost} time(s)`);
      if (started !== 1 || live !== 2 || lost !== 1) throw new Error(`${svc} should start once, find T3 twice and log the loss once; see .sim/${svc}.log`);
    }
    await j.seePhone(/^(?![\s\S]*lost T3)[\s\S]*Settings/, 20_000);
    await j.phoneShot("services-back");
  },
};
