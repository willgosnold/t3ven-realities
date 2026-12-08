// Whether the ear answers: a short silent utterance, timed from open to final text.
import { problemOf, type VoiceProblem } from "./problems.ts";
import { TranscriberError, type Transcriber } from "./transcriber.ts";

export type EarCheck = { ok: true; ms: number } | { ok: false; problem: VoiceProblem };

/** A quarter second of silence: enough for the ear to decode, short enough to answer at once. */
const SILENCE = new Uint8Array(8000);

export async function checkEar(transcriber: Transcriber, timeoutMs = 5000, now = () => performance.now()): Promise<EarCheck> {
  const t0 = now();
  const session = transcriber.open();
  session.push(SILENCE);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<EarCheck>((resolve) => {
    timer = setTimeout(() => {
      session.cancel();
      resolve({ ok: false, problem: "silent" });
    }, timeoutMs);
  });
  const answer = session.end().then(
    (): EarCheck => ({ ok: true, ms: Math.round(now() - t0) }),
    (e: unknown): EarCheck => ({ ok: false, problem: e instanceof TranscriberError && e.kind !== "cancelled" ? problemOf(e.kind) : "failed" }),
  );
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}
