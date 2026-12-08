// The mic and the ear. While the voice screen wants a take, the mic is open and its frames go to
// the ear; when the want goes, however it goes, the mic closes and the ear's session ends.
// While the HUD wants the name listened for, the mic is open for the ear's wake mode; when the ear
// hears it, that session and that open mic are handed to the take the HUD starts, so no word
// after the name is lost. Only transcripts enter the loop.
import type { Effect, Msg } from "../hud/state.ts";
import { problemOf, type VoiceProblem } from "../voice/problems.ts";
import { wakeNames } from "../voice/address.ts";
import type { Transcriber, TranscriberError, TranscriptionSession } from "../voice/transcriber.ts";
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
  /** The ear, whatever engine the phone chose: only the ear listens for the name. Null: none set up. */
  ear(): Transcriber | null;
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

type VoiceEffect<K extends "voice.countdown" | "voice.end" | "voice.listen" | "voice.wake"> = Extract<Effect, { type: K }>;

export interface VoiceDrivers {
  "voice.countdown"(e: VoiceEffect<"voice.countdown">): void;
  "voice.end"(e: VoiceEffect<"voice.end">): void;
  "voice.listen"(e: VoiceEffect<"voice.listen">): void;
  "voice.wake"(e: VoiceEffect<"voice.wake">): void;
}

/** Where a session's transcripts go: the take that owns it. */
interface Sink {
  partial(text: string): void;
  final(text: string): void;
  revised(text: string): void;
  error(err: TranscriberError): void;
}

/** A wake session that heard the name, its mic still open, waiting for its take. */
interface Handoff {
  session: TranscriptionSession;
  unsubscribe(): void;
  attach(sink: Sink): void;
  stale: ReturnType<typeof setTimeout> | undefined;
}

/** A woken session no take adopted in this long is dropped, its mic closed. */
const HANDOFF_MS = 2_000;
/** A wake session the ear dropped is opened again after this long, while still wanted. */
const WAKE_RETRY_MS = 5_000;
/** How often listening looks again for an ear not yet known, as at launch before the phone page is up. */
const EAR_WAIT_MS = 1_000;

/** `keep(effect, stop)` hands the kernel's cancel a way to stop what an effect left running. */
export function voiceDrivers(ctx: VoiceContext, keep: (e: Effect, stop: () => void) => void, limits = VOICE_LIMITS): VoiceDrivers {
  /** How to end each take that is recording, by take id. */
  const ending = new Map<number, () => void>();
  let handoff: Handoff | null = null;
  const micOff = () => ctx.mic(false).catch((err) => ctx.log(`mic off failed: ${String(err)}`));

  return {
    "voice.countdown": (e) => {
      const timer = setInterval(() => ctx.dispatch({ type: "voice.tick", take: e.take }), limits.tickMs);
      keep(e, () => clearInterval(timer));
    },

    "voice.end": (e) => ending.get(e.take)?.(),

    "voice.wake": (e) => {
      let live = true;
      let current: { session: TranscriptionSession; unsubscribe(): void } | null = null;
      let retry: ReturnType<typeof setTimeout> | undefined;
      let micOn = false;
      const open = () => {
        if (!live) return;
        const ear = ctx.ear();
        if (!ear) return void (retry = setTimeout(open, EAR_WAIT_MS));
        if (!micOn) {
          micOn = true;
          ctx.mic(true).catch((err) => ctx.log(`mic on failed: ${String(err)}`));
        }
        let sink: Sink | null = null;
        const early: { partial?: string; final?: string; error?: TranscriberError } = {};
        const session = ear.open({
          hints: ["T-3PO", ...wakeNames(e.phrases)],
          wake: {
            phrases: e.phrases,
            onWoke: () => {
              if (!live || !current) return;
              const h: Handoff = {
                ...current,
                stale: undefined,
                attach(to) {
                  sink = to;
                  if (early.partial !== undefined) to.partial(early.partial);
                  if (early.final !== undefined) to.final(early.final);
                  if (early.error) to.error(early.error);
                },
              };
              handoff = h;
              current = null;
              ctx.dispatch({ type: "voice.woke" });
            },
          },
          onPartial: (text) => (sink ? sink.partial(text) : void (early.partial = text)),
          onFinal: (text) => (sink ? sink.final(text) : void (early.final = text)),
          onRevised: (text) => sink?.revised(text),
          onError: (err) => {
            if (err.kind === "cancelled") return;
            if (sink) return sink.error(err);
            if (handoff?.session === session) return void (early.error = err);
            // The ear dropped the spotting session: open another while the name is still wanted.
            ctx.log(`listening for the name failed: ${err.message}`);
            current?.unsubscribe();
            current = null;
            retry = setTimeout(open, WAKE_RETRY_MS);
          },
        });
        current = { session, unsubscribe: ctx.streams.audio.subscribe((pcm) => session.push(pcm)) };
      };
      open();
      keep(e, () => {
        live = false;
        clearTimeout(retry);
        // Woken: the mic stays open for the take the HUD is starting, unless none adopts it.
        const h = handoff;
        if (h && !current) {
          h.stale = setTimeout(() => {
            if (handoff !== h) return;
            handoff = null;
            h.unsubscribe();
            h.session.cancel();
            micOff();
          }, HANDOFF_MS);
          return;
        }
        current?.unsubscribe();
        current?.session.cancel();
        current = null;
        if (micOn) micOff();
      });
    },

    "voice.listen": (e) => {
      const { take } = e;
      let live = true;
      const fail = (problem: VoiceProblem) => live && ctx.dispatch({ type: "voice.failed", take, problem });
      let finalSeen = false;
      const sink: Sink = {
        partial: (text) => live && ctx.dispatch({ type: "voice.partial", take, text }),
        final: (text) => {
          finalSeen = true;
          if (live) ctx.dispatch({ type: "voice.final", take, text, autoSend: ctx.autoSend });
        },
        // The listen ends with the final, so a revision comes after it. The voice screen applies it
        // only while it still shows that take's text.
        revised: (text) => ctx.dispatch({ type: "voice.revised", take, text }),
        error: (err) => err.kind !== "cancelled" && fail(problemOf(err.kind)),
      };
      // A take the ear woke carries on the wake session, its mic already open.
      const adopted = e.woke ? handoff : null;
      if (adopted) {
        handoff = null;
        clearTimeout(adopted.stale);
        adopted.attach(sink);
      }
      const transcriber = adopted ? null : ctx.transcriber();
      if (!adopted && !transcriber) {
        queueMicrotask(() => fail("no-ear"));
        return keep(e, () => void (live = false));
      }
      const session =
        adopted?.session ??
        transcriber!.open({ hints: e.hints, context: e.context, revise: e.revise, onPartial: sink.partial, onFinal: sink.final, onRevised: sink.revised, onError: sink.error });
      const unsubscribe = adopted?.unsubscribe ?? ctx.streams.audio.subscribe((pcm) => session.push(pcm));
      let micOpen = true;
      let waiting: ReturnType<typeof setTimeout> | undefined;
      const closeMic = () => {
        if (!micOpen) return;
        micOpen = false;
        unsubscribe();
        clearTimeout(cap);
        micOff();
      };
      const end = () => {
        if (!micOpen) return;
        closeMic();
        session.end().catch(() => {}); // onFinal or onError reports it
        waiting = setTimeout(() => fail("silent"), limits.finalWaitMs);
      };
      const cap = setTimeout(end, limits.maxTakeMs);
      if (!adopted)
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
