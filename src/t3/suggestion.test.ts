import { describe, expect, test } from "bun:test";
import { decodeThread } from "./decode.ts";
import { suggestionFor } from "./suggestion.ts";

// A shell row as a 0.1.15 server sends it, cut to the fields the rule reads.
const thread = (over: Record<string, unknown> = {}) =>
  decodeThread({ id: "t", projectId: "p", title: "x", status: "completed", latestRunId: "r2", updatedAt: "2026-12-07T10:05:00.000Z", ...over })!;
const suggestion = { runId: "r2", text: "commit this" };

describe("suggestionFor, as T3 Code offers it", () => {
  test("offers the text while its run is the latest and completed", () => {
    expect(suggestionFor(thread(), suggestion)).toBe("commit this");
  });

  test("a suggestion from an earlier run is stale", () => {
    expect(suggestionFor(thread({ latestRunId: "r3" }), suggestion)).toBeNull();
  });

  test("a run that is working, failed or was stopped offers nothing", () => {
    for (const status of ["running", "failed", "interrupted", "waiting"]) expect(suggestionFor(thread({ status }), suggestion)).toBeNull();
  });

  test("no suggestion, no text", () => {
    expect(suggestionFor(thread(), null)).toBeNull();
    expect(suggestionFor(thread(), undefined)).toBeNull();
  });
});
