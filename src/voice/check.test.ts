import { expect, test } from "bun:test";
import { checkEar } from "./check.ts";
import { TranscriberError, type Transcriber } from "./transcriber.ts";

/** A transcriber whose end() settles as `answer` says, and that records a cancel. */
function ear(answer: "final" | "never" | TranscriberError) {
  const seen = { pushed: 0, cancelled: false };
  const transcriber: Transcriber = {
    open: () => ({
      push: () => void seen.pushed++,
      end: () => (answer === "final" ? Promise.resolve({ text: "" }) : answer === "never" ? new Promise(() => {}) : Promise.reject(answer)),
      cancel: () => void (seen.cancelled = true),
    }),
  };
  return { transcriber, seen };
}

test("the ear answers a short silence with its final text, timed", async () => {
  let t = 0;
  const { transcriber, seen } = ear("final");
  expect(await checkEar(transcriber, 1000, () => (t += 40))).toEqual({ ok: true, ms: 40 });
  expect(seen.pushed).toBe(1);
});

test("an ear that refuses, cannot be reached, or never answers says which", async () => {
  expect(await checkEar(ear(new TranscriberError("unauthorized", "no")).transcriber)).toEqual({ ok: false, problem: "refused" });
  expect(await checkEar(ear(new TranscriberError("unreachable", "no")).transcriber)).toEqual({ ok: false, problem: "unreachable" });
  const silent = ear("never");
  expect(await checkEar(silent.transcriber, 10)).toEqual({ ok: false, problem: "silent" });
  expect(silent.seen.cancelled).toBe(true);
});
