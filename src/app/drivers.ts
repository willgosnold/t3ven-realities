// Effects out. One driver per Effect type; results come back as Msgs.
import type { EvenAppBridge } from "@evenrealities/even_hub_sdk";
import type { Ear } from "../config/ear.ts";
import { effectKey, type Effect, type Msg } from "../hud/state.ts";
import type { T3Client } from "../t3/client.ts";
import { answerQuestion, interrupt, markVisited, settleThread, snoozeThread } from "../t3/commands.ts";
import type { Delivery, Question, RuntimeRequestId, ThreadFeed, ThreadId } from "../t3/types.ts";
import type { Streams } from "./events.ts";

export interface DriverContext {
  bridge: EvenAppBridge;
  client: T3Client;
  dispatch(msg: Msg): void;
  /** Where the voice code sends audio, or null until the operator sets the ear up on the phone. */
  readonly ear: Ear | null;
  log(msg: string): void;
  streams: Streams;
}

/** The type makes an Effect without a driver a compile error. */
export type Drivers = { [K in Effect["type"]]: (effect: Extract<Effect, { type: K }>) => void };

const CLOCK_MS = 10_000;

/** What the strip says once the server took a sent message. Nothing is queued silently. */
const DELIVERED: Record<Delivery, string> = { queued: "Queued", started: "Started", steered: "Steered" };

/** The request's questions while it is still pending in the feed, else null. */
function questionsIn(feed: ThreadFeed, requestId: RuntimeRequestId): Question[] | null {
  const open = feed.records.requests.some((r) => r.id === requestId && r.pending);
  const prompt = feed.records.prompts.find((p) => p.kind === "question" && p.requestId === requestId);
  return open && prompt?.kind === "question" && prompt.questions.length ? prompt.questions : null;
}

export function createDrivers(ctx: DriverContext): Drivers {
  /** How to stop each effect that keeps running, by `effectKey`, until the kernel cancels it. */
  const running = new Map<string, () => void>();
  const keep = (e: Effect, stop: () => void) => {
    running.get(effectKey(e))?.();
    running.set(effectKey(e), stop);
  };
  /** An action that failed says so in the strip. */
  const failed = (text: string) => (err: unknown) => {
    ctx.log(`${text}: ${String(err)}`);
    ctx.dispatch({ type: "notice", text });
  };
  /** A settle or snooze that failed brings its card back and says so. */
  const putBack = (threadId: ThreadId, text: string) => (err: unknown) => {
    ctx.dispatch({ type: "away.undo", threadId });
    failed(text)(err);
  };
  const fetchQuestion = (threadId: ThreadId, requestId: RuntimeRequestId) =>
    ctx.client
      .readThread(threadId)
      .then((feed) => ctx.dispatch({ type: "t3.question", requestId, questions: questionsIn(feed, requestId) }))
      .catch(failed("Load failed"));

  return {
    "app.exit": () => void ctx.bridge.shutDownPageContainer(1),
    cancel: (e) => {
      running.get(effectKey(e.effect))?.();
      running.delete(effectKey(e.effect));
    },
    clock: (e) => {
      const tick = () => ctx.dispatch({ type: "clock", now: Date.now() });
      const timer = setInterval(tick, CLOCK_MS);
      queueMicrotask(tick);
      keep(e, () => clearInterval(timer));
    },
    "notice.expire": (e) => void setTimeout(() => ctx.dispatch({ type: "notice.clear", id: e.id }), e.ms),
    "t3.answer": (e) => {
      // A failed answer leaves the question pending, so read it again to make its card answerable.
      ctx.client.run(answerQuestion(e.threadId, e.requestId, e.answers)).catch((err) => {
        failed("Answer failed")(err);
        void fetchQuestion(e.threadId, e.requestId);
      });
    },
    "t3.fetchQuestion": (e) => void fetchQuestion(e.threadId, e.requestId),
    "t3.interrupt": (e) => void ctx.client.run(interrupt(e.threadId)).catch(failed("Stop failed")),
    "t3.read": (e) =>
      void ctx.client
        .readThread(e.threadId)
        .then((feed) => ctx.dispatch({ type: "t3.read", threadId: e.threadId, stop: e.stop, feed }))
        .catch(failed("Load failed")),
    "t3.respond": (e) => {
      ctx.client
        .dispatch({ type: "runtime-request.respond", commandId: crypto.randomUUID(), threadId: e.threadId, requestId: e.requestId, decision: e.decision })
        .catch((err) => ctx.log(`approval failed: ${String(err)}`));
    },
    "t3.send": (e) => {
      ctx.client
        .sendMessage({ threadId: e.threadId, text: e.text })
        .then(({ delivery }) => delivery !== "unknown" && ctx.dispatch({ type: "notice", text: DELIVERED[delivery] }))
        .catch(failed("Send failed"));
    },
    "t3.settle": (e) => void ctx.client.run(settleThread(e.threadId)).catch(putBack(e.threadId, "Settle failed")),
    "t3.snooze": (e) => void ctx.client.run(snoozeThread(e.threadId, e.until)).catch(putBack(e.threadId, "Snooze failed")),
    "t3.subscribeThread": (e) => keep(e, ctx.client.subscribeThread(e.threadId, (feed) => ctx.dispatch({ type: "t3.thread", feed }))),
    "t3.visit": (e) => void ctx.client.run(markVisited(e.threadId, e.at)).catch((err) => ctx.log(`visit failed: ${String(err)}`)),
  };
}

export function run(drivers: Drivers, effect: Effect): void {
  (drivers[effect.type] as (e: Effect) => void)(effect);
}
