import { expect, test } from "bun:test";
import { listenRow } from "./page.ts";

test("the setting says what it costs: bystanders' speech reaches bob and is discarded, and it always uses the ear", () => {
  const html = listenRow(true, true);
  expect(html).toContain('data-action="listen" checked');
  expect(html).toContain("other people&#39;s speech near you streams to bob and is discarded there");
  expect(html).toContain("always uses the ear");
  expect(html).not.toContain("Off on this surface");
});

test("where the mic cannot stay open it says why nothing listens", () => {
  expect(listenRow(true, false)).toContain("Off on this surface until the first-day check finds the mic can stay open");
});
