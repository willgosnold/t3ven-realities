// The mic and the ear. While the voice screen wants a take, the mic is open and its frames go to
// the ear; when the want goes, however it goes, the mic closes and the ear's session ends.
// Only transcripts enter the loop.
import type { Effect, Msg } from "../hud/state.ts";
import { problemOf, type VoiceProblem } from "../voice/problems.ts";
import type { Transcriber } from "../voice/transcriber.ts";
import type { Port } from "../surface/surface.ts";

export interface VoiceContext {
  dispatch(msg: Msg): void;
  /** The phone's setting: show the final text with a countdown and send it unasked. */
  readonly autoSend: boolean;
  /** Mic frames arrive on `streams.audio`, 16 kHz s16le mono. */
  streams: { audio: Port<Uint8Array> };
  /** Turns the glasses mic on or off. Resolves false when the glasses refuse. */
  mic(on: boolean): Promise<boolean>;
  /** The engine the phone chose, or null until the operator sets one up. */
  transcriber(): Transcriber | null;
  log(msg: string): void;
}

export interface VoiceLimits {
  /** The ear ends an utterance at 60 s. Past this the app ends it itself. */
  maxTakeMs: number;
  /** How long the final text may take once the operator stopped. */
  finalWaitMs: number;
  tickMs: number;
}

export const VOICE_LIMITS: VoiceLimits = { maxTakeMs: 61_000, finalWaitMs: 10_000, tickMs: 1000 };

type VoiceEffect<K extends "voice.countdown" | "voice.end" | "voice.listen"> = Extract<Effect, { type: K }>;

export interface VoiceDrivers {
  "voice.countdown"(e: VoiceEffect<"voice.countdown">): void;
  "voice.end"(e: VoiceEffect<"voice.end">): void;
  "voice.listen"(e: VoiceEffect<"voice.listen">): void;
}

/** `keep(effect, stop)` hands the kernel's cancel a way to stop what an effect left running. */
export function voiceDrivers(ctx: VoiceContext, keep: (e: Effect, stop: () => void) => void, limits = VOICE_LIMITS): VoiceDrivers {
  /** How to end each take that is recording, by take id. */
  const ending = new Map<number, () => void>();

  return {
    "voice.countdown": (e) => {
      const timer = setInterval(() => ctx.dispatch({ type: "voice.tick", take: e.take }), limits.tickMs);
      keep(e, () => clearInterval(timer));
    },

    "voice.end": (e) => ending.get(e.take)?.(),

    "voice.listen": (e) => {
      const { take } = e;
      let live = true;
      const fail = (problem: VoiceProblem) => live && ctx.dispatch({ type: "voice.failed", take, problem });
      const transcriber = ctx.transcriber();
      if (!transcriber) {
        queueMicrotask(() => fail("no-ear"));
        return keep(e, () => void (live = false));
      }

      let finalSeen = false;
      const session = transcriber.open({
        hints: e.hints,
        context: e.context,
        revise: e.revise,
        onPartial: (text) => live && ctx.dispatch({ type: "voice.partial", take, text }),
        onFinal: (text) => {
          finalSeen = true;
          if (live) ctx.dispatch({ type: "voice.final", take, text, autoSend: ctx.autoSend });
        },
        // The listen ends with the final, so a revision comes after it. The voice screen applies it
        // only while it still shows that take's text.
        onRevised: (text) => ctx.dispatch({ type: "voice.revised", take, text }),
        onError: (err) => err.kind !== "cancelled" && fail(problemOf(err.kind)),
      });
      const unsubscribe = ctx.streams.audio.subscribe((pcm) => session.push(pcm));
      let micOpen = true;
      let waiting: ReturnType<typeof setTimeout> | undefined;
      const closeMic = () => {
        if (!micOpen) return;
        micOpen = false;
        unsubscribe();
        clearTimeout(cap);
        ctx.mic(false).catch((err) => ctx.log(`mic off failed: ${String(err)}`));
      };
      const end = () => {
        if (!micOpen) return;
        closeMic();
        session.end().catch(() => {}); // onFinal or onError reports it
        waiting = setTimeout(() => fail("silent"), limits.finalWaitMs);
      };
      const cap = setTimeout(end, limits.maxTakeMs);
      ctx.mic(true).then(
        (ok) => ok || fail("mic"),
        (err) => {
          ctx.log(`mic on failed: ${String(err)}`);
          fail("mic");
        },
      );
      ending.set(take, end);
      keep(e, () => {
        live = false;
        ending.delete(take);
        clearTimeout(waiting);
        closeMic();
        if (!finalSeen) session.cancel(); // after the final the session only waits for its revision
      });
    },
  };
}
