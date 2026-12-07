// Effects out. One driver per Effect type; results come back as Msgs.
import type { EvenAppBridge } from "@evenrealities/even_hub_sdk";
import type { Effect, Msg } from "../hud/state.ts";
import type { T3Client } from "../t3/client.ts";
import { answerQuestion, interrupt, markVisited, settleThread } from "../t3/commands.ts";
import type { Delivery, Question, RuntimeRequestId, ThreadFeed, ThreadId } from "../t3/types.ts";
import type { Streams } from "./events.ts";

export interface DriverContext {
  bridge: EvenAppBridge;
  client: T3Client;
  dispatch(msg: Msg): void;
  log(msg: string): void;
  streams: Streams;
}

/** The type makes an Effect without a driver a compile error. */
export type Drivers = { [K in Effect["type"]]: (effect: Extract<Effect, { type: K }>) => void };

const REPLY_GAP_MS = 1500;

/** What the strip says once the server took a sent message. Nothing is queued silently. */
const DELIVERED: Record<Delivery, string> = { queued: "Queued", started: "Started", steered: "Steered" };

/** The request's questions while it is still pending in the feed, else null. */
function questionsIn(feed: ThreadFeed, requestId: RuntimeRequestId): Question[] | null {
  const open = feed.records.requests.some((r) => r.id === requestId && r.pending);
  const prompt = feed.records.prompts.find((p) => p.kind === "question" && p.requestId === requestId);
  return open && prompt?.kind === "question" && prompt.questions.length ? prompt.questions : null;
}

export function createDrivers(ctx: DriverContext): Drivers {
  /** An action that failed says so in the strip. */
  const failed = (text: string) => (err: unknown) => {
    ctx.log(`${text}: ${String(err)}`);
    ctx.dispatch({ type: "notice", text });
  };
  const fetchQuestion = (threadId: ThreadId, requestId: RuntimeRequestId) =>
    ctx.client
      .readThread(threadId)
      .then((feed) => ctx.dispatch({ type: "t3.question", requestId, questions: questionsIn(feed, requestId) }))
      .catch(failed("Load failed"));

  return {
    "app.exit": () => void ctx.bridge.shutDownPageContainer(1),
    "notice.expire": (e) => void setTimeout(() => ctx.dispatch({ type: "notice.clear", id: e.id }), e.ms),
    "t3.answer": (e) => {
      // A failed answer leaves the question pending, so read it again to make its card answerable.
      ctx.client.run(answerQuestion(e.threadId, e.requestId, e.answers)).catch((err) => {
        failed("Answer failed")(err);
        void fetchQuestion(e.threadId, e.requestId);
      });
    },
    "t3.fetchQuestion": (e) => void fetchQuestion(e.threadId, e.requestId),
    "t3.fetchReply": latestOnly(REPLY_GAP_MS, async (e) => {
      const reply = await ctx.client.latestReply(e.threadId);
      ctx.dispatch({ type: "t3.reply", threadId: e.threadId, at: e.at, reply });
    }, ctx.log),
    "t3.interrupt": (e) => void ctx.client.run(interrupt(e.threadId)).catch(failed("Stop failed")),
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
    "t3.settle": (e) => void ctx.client.run(settleThread(e.threadId)).catch(failed("Settle failed")),
    "t3.visit": (e) => void ctx.client.run(markVisited(e.threadId, e.at)).catch((err) => ctx.log(`visit failed: ${String(err)}`)),
  };
}

export function run(drivers: Drivers, effect: Effect): void {
  (drivers[effect.type] as (e: Effect) => void)(effect);
}

/** One call in flight. Calls that arrive meanwhile collapse into the latest, run `gapMs` after. */
function latestOnly<E>(gapMs: number, call: (e: E) => Promise<void>, log: (msg: string) => void): (e: E) => void {
  let busy = false;
  let next: E | null = null;
  const go = (e: E) => {
    if (busy) {
      next = e;
      return;
    }
    busy = true;
    call(e)
      .catch((err) => log(`${String(err)}`))
      .finally(() =>
        setTimeout(() => {
          busy = false;
          const queued = next;
          next = null;
          if (queued) go(queued);
        }, gapMs),
      );
  };
  return go;
}
