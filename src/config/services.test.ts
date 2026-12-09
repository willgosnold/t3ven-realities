import { expect, test } from "bun:test";
import { LOST_AFTER_MS, observe, readServices, remedy, statusUrls, troubled, type ServiceRead } from "./services.ts";

const lost = { t3: "offline" as const, t3ForMs: 74 * 60_000, t3Problem: { kind: "unreachable" as const, detail: "http://100.81.1.81:3773: ECONNREFUSED" } };
const live = { t3: "live" as const, t3ForMs: 5_000, t3Problem: null };

test("a service lost longer than a restart takes is named, since when it lost T3 on this phone's clock", () => {
  const now = 1_000_000_000;
  const views = observe([], [{ service: "digest", answer: lost }, { service: "notifier", answer: live }], now);
  expect(troubled(views, now)).toEqual([{ service: "digest", kind: "lost", since: now - 74 * 60_000, problem: lost.t3Problem }]);
});

test("a T3 restart is not a loss: offline for less than a restart takes names nothing", () => {
  const now = 1_000_000_000;
  const views = observe([], [{ service: "gateway", answer: { ...lost, t3ForMs: 4_000 } }], now);
  expect(troubled(views, now)).toEqual([]);
});

test("a service that stops answering is named once it has been quiet past the threshold, from its first quiet read", () => {
  const silent: ServiceRead[] = [{ service: "notifier", answer: "silent" }];
  const first = observe([], silent, 0);
  expect(troubled(first, 0)).toEqual([]);
  const later = observe(first, silent, LOST_AFTER_MS);
  expect(troubled(later, LOST_AFTER_MS)).toEqual([{ service: "notifier", kind: "silent", since: 0, problem: null }]);
  expect(observe(later, [{ service: "notifier", answer: live }], LOST_AFTER_MS + 1)[0]!.kind).toBe("holds");
});

test("each loss says the one thing to do on bob", () => {
  const view = (problem: (typeof lost)["t3Problem"] | { kind: "refused" | "no-address"; detail: string } | null, kind: "lost" | "silent" = "lost") => ({ service: "digest" as const, kind, since: 0, problem });
  expect(remedy(view({ kind: "refused", detail: "x" }), "bob").todo).toBe("On bob: delete ~/.config/t3ven/digest.env, then run scripts/services.sh install. It issues a new session.");
  expect(remedy(view(lost.t3Problem), "bob").todo).toContain("systemctl --user status t3code");
  expect(remedy(view({ kind: "no-address", detail: "x" }), "bob").todo).toContain("systemctl --user start t3code");
  expect(remedy(view(null, "silent"), "bob").todo).toContain("systemctl --user restart t3ven-digest");
});

test("the statuses are read beside T3, a 404 is a service this machine does not run, and no answer is silence", async () => {
  const urls = statusUrls("https://bob.example/", { digest: "https://elsewhere.example/digest/" });
  expect(urls).toEqual({ notifier: "https://bob.example/even/v1/status", digest: "https://elsewhere.example/digest/v1/status", gateway: "https://bob.example/t3po/v1/status" });
  const reads = await readServices(urls, async (url) => {
    if (url.includes("/even/")) return Response.json({ version: 1, ...lost });
    if (url.includes("/t3po/")) return new Response("not found", { status: 404 });
    throw new TypeError("Failed to fetch");
  });
  expect(reads).toEqual([
    { service: "notifier", answer: lost },
    { service: "digest", answer: "silent" },
    { service: "gateway", answer: "absent" },
  ]);
});
