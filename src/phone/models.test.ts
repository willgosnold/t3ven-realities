import { expect, test } from "bun:test";
import { digestRow, fixedRow, type ModelsView } from "./models.ts";

const digest = (value: ModelsView["digest"]["state"]): ModelsView["digest"] => ({ url: "https://bob/digest", custom: false, state: value });

test("Card summaries picks the digest's effort beside its model, as the service reports it", () => {
  const html = digestRow(digest({ kind: "ok", value: { model: "sonnet", effort: "medium" }, saving: false, failed: false }), false);
  expect(html).toContain('data-action="digest-model"');
  expect(html).toMatch(/data-action="digest-effort"[^]*<option value="medium" selected>/);
  expect(html).toContain("Sonnet 5.5 at medium effort");
});

test("a digest service older than the setting gets no effort control, never one that does nothing", () => {
  const html = digestRow(digest({ kind: "ok", value: { model: "sonnet" }, saving: false, failed: false }), false);
  expect(html).toContain('data-action="digest-model"');
  expect(html).not.toContain("digest-effort");
});

test("with Off there is no call, so no effort to pick", () => {
  expect(digestRow(digest({ kind: "ok", value: { model: "off", effort: "low" }, saving: false, failed: false }), false)).not.toContain("digest-effort");
});

test("the Models section names the parts that run with no choice", () => {
  const html = fixedRow();
  for (const part of ["Moonshine", "Silero", "Piper"]) expect(html).toContain(part);
  expect(html).not.toContain("<select");
});
