import { expect, test } from "bun:test";
import { NO_WAKE, wakeCard, type WakeView } from "./wake.ts";

const ok = (phrases: string[], over: Partial<WakeView> = {}): WakeView => ({ ...NO_WAKE, phrases: { kind: "ok", value: phrases, saving: false, failed: false }, ...over });

test("lists the gateway's phrases, each removable, with a field to add one", () => {
  const html = wakeCard(ok(["Hey T-3PO", "T-3PO"]));
  expect(html).toContain("<h2>Wake phrases</h2>");
  expect(html).toContain('data-action="wake-remove" data-key="Hey T-3PO"');
  expect(html).toContain('data-action="wake-remove" data-key="T-3PO"');
  expect(html).toContain('name="wake-phrase"');
});

test("the last phrase cannot be removed", () => {
  expect(wakeCard(ok(["Hey Jarvis"]))).toMatch(/data-key="Hey Jarvis" disabled/);
});

test("with the gateway out of reach it says what the glasses use instead, and offers to ask again", () => {
  const html = wakeCard({ ...NO_WAKE, phrases: { kind: "unavailable", why: "no answer" } });
  expect(html).toContain("Unavailable: no answer");
  expect(html).toContain("Hey T-3PO and T-3PO");
  expect(html).toContain('data-action="wake-retry"');
});

test("after words go to T-3PO with no confirm step, it shows what T-3PO started and offers T-3PO's own Undo", () => {
  const html = wakeCard(ok(["T-3PO"], { launched: ["fix the oauth redirect"] }));
  expect(html).toContain("Sent to T-3PO");
  expect(html).toContain("Started: fix the oauth redirect");
  expect(html).toContain('data-action="t3po-undo"');
  expect(wakeCard(ok(["T-3PO"]))).not.toContain("t3po-undo");
});
