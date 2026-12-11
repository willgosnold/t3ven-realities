// Effects out. One driver per Effect type; results come back as Msgs.
import type { DigestWatcher } from "../digest/client.ts";
import { SITUATION, type Sent } from "../hud/phrases.ts";
import { effectKey, type Effect, type Msg } from "../hud/state.ts";
import type { T3Client } from "../t3/client.ts";
import { answerQuestion, interrupt, markVisited, respondToApproval, settleThread, snoozeThread, type SendMode } from "../t3/commands.ts";
import { moveNotice, moveThread } from "../t3/move.ts";
import { HOME_MACHINE, type Delivery, type Question, type RuntimeRequestId, type ThreadFeed, type ThreadId, type ThreadShell } from "../t3/types.ts";
import { ensureT3po } from "../t3po/t3po.ts";
import { undoLaunches, whereTitle } from "../t3po/undo.ts";
import type { Transcriber } from "../voice/transcriber.ts";
import type { Streams } from "../surface/surface.ts";
import type { Findings } from "../hud/check.ts";
import { voiceDrivers } from "./voice.ts";

export interface DriverContext {
  /** The phone's setting: send the final text after a countdown, without a tap. */
  readonly autoSend: boolean;
  /** The home machine's client: T-3PO lives there. */
  client: T3Client;
  /** The client of the machine the thread lives on. Throws while that machine is not connected. Absent: one machine, `client`. */
  clientFor?(threadId: ThreadId): T3Client;
  /** Whether the thread lives on the home machine, where T-3PO lives. Absent: one machine, so always. */
  atHome?(threadId: ThreadId): boolean;
  /** The digest service's digests. Watching one never gates anything. */
  digests: DigestWatcher;
  dispatch(msg: Msg): void;
  /** Leaves the app. */
  exit(): void;
  /** The first-day check finished: the phone sets the switches from what it found. */
  checkDone?(found: Findings): void;
  /** A message the operator sent to a thread from the glasses, for Quick reply's phrases. */
  learn?(sent: Sent): void;
  log(msg: string): void;
  /** Turns the mic on or off. Resolves false when the device refuses. */
  mic(on: boolean): Promise<boolean>;
  streams: Streams;
  /** The live threads in the shell, where T-3PO is found. */
  threads(): Iterable<ThreadShell>;
  /** T-3PO's title and tag. A dev checkout's starts with its demo tag, so the dev fence lets it through. */
  readonly t3poName: string;
  /** Where the voice code sends audio: the ear or T3, as the phone chose; null until one is set up. */
  transcriber(): Transcriber | null;
  /** The ear, whatever engine the phone chose: only the ear listens for the name. */
  ear(): Transcriber | null;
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
  const clientFor = (threadId: ThreadId): T3Client => (ctx.clientFor ? ctx.clientFor(threadId) : ctx.client);
  const atHome = (threadId: ThreadId) => ctx.atHome?.(threadId) ?? true;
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
  /** Runs `f` on the client of the thread's machine. Rejects, never throws, while that machine is away. */
  const call = <T>(threadId: ThreadId, f: (client: T3Client) => Promise<T>): Promise<T> => Promise.resolve().then(() => f(clientFor(threadId)));
  /** T-3PO and what it launched live on the home machine. */
  const homeThreads = () => [...ctx.threads()].filter((t) => atHome(t.id));
  const fetchQuestion = (threadId: ThreadId, requestId: RuntimeRequestId) =>
    Promise.resolve()
      .then(() => clientFor(threadId).readThread(threadId))
      .then((feed) => ctx.dispatch({ type: "t3.question", requestId, questions: questionsIn(feed, requestId) }))
      .catch(failed("Load failed"));
  const answer = (threadId: ThreadId, requestId: RuntimeRequestId, answers: Record<string, string | string[]>) =>
    // A failed answer leaves the question pending, so read it again to make its card answerable.
    call(threadId, (c) => c.run(answerQuestion(threadId, requestId, answers))).catch((err) => {
      failed("Answer failed")(err);
      void fetchQuestion(threadId, requestId);
    });
  /** The operator's words go as said, with nothing added, and the strip says how the server took it. */
  const deliver = async (threadId: ThreadId, text: string, mode: SendMode) => {
    const { messageId, delivery } = await clientFor(threadId).sendMessage({ threadId, text, mode });
    if (delivery !== "unknown") ctx.dispatch({ type: "notice", text: DELIVERED[delivery] });
    return messageId;
  };
  /** Words the operator said or typed to a thread count toward Quick reply's phrases, in the situation the thread was in when sent. Words a row offered do not. */
  const reply = async (threadId: ThreadId, text: string, offered: boolean) => {
    const status = [...ctx.threads()].find((t) => t.id === threadId)?.status ?? "idle";
    const id = await deliver(threadId, text, "auto");
    if (!offered) ctx.learn?.({ id, threadId, text, situation: SITUATION[status], at: new Date().toISOString() });
  };

  return {
    "app.exit": () => ctx.exit(),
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
    // One digest service, on the home machine, digests every machine's threads.
    "digest.watch": (e) => keep(e, ctx.digests.watch(e.threadId, (digest) => ctx.dispatch({ type: "digest", digest }), e.machine)),
    // The first-day check's mic step: the mic open for its minute, counted in 100 ms of audio, whatever size the frames come in.
    "check.mic": (e) => {
      let bytes = 0;
      const frames = () => Math.floor(bytes / 3200);
      const unsubscribe = ctx.streams.audio.subscribe((pcm) => void (bytes += pcm.length));
      ctx.mic(true).catch((err) => ctx.log(`mic on failed: ${String(err)}`));
      const tick = setInterval(() => ctx.dispatch({ type: "check.heard", frames: frames() }), 1000);
      const done = setTimeout(() => (ctx.dispatch({ type: "check.heard", frames: frames() }), ctx.dispatch({ type: "check.due", step: "mic" })), e.ms);
      keep(e, () => {
        clearInterval(tick);
        clearTimeout(done);
        unsubscribe();
        ctx.mic(false).catch((err) => ctx.log(`mic off failed: ${String(err)}`));
      });
    },
    "check.timer": (e) => {
      const timer = setTimeout(() => ctx.dispatch({ type: "check.due", step: e.step }), e.ms);
      keep(e, () => clearTimeout(timer));
    },
    "hardware.save": (e) => ctx.checkDone?.(e.found),
    "notice.expire": (e) => void setTimeout(() => ctx.dispatch({ type: "notice.clear", id: e.id }), e.ms),
    "rest.timer": (e) => {
      const timer = setTimeout(() => ctx.dispatch({ type: "rest.due", id: e.id }), e.ms);
      keep(e, () => clearTimeout(timer));
    },
    // Every destination gets the operator's words as said, with nothing added.
    say: ({ to, text, offered }) => {
      if (to.kind === "answer") return void answer(to.threadId, to.requestId, { [to.questionId]: text });
      if (to.kind === "thread") return void reply(to.threadId, text, !!offered).catch(failed("Send failed"));
      // A T-3PO made just now is still reading its instructions, so the words wait for that turn.
      void ensureT3po(ctx.client, { threads: homeThreads(), name: ctx.t3poName })
        .then(({ threadId, created }) => deliver(threadId, text, created ? "queue" : "auto"))
        .catch(failed("Send failed"));
    },
    "t3.answer": (e) => void answer(e.threadId, e.requestId, e.answers),
    "t3.fetchQuestion": (e) => void fetchQuestion(e.threadId, e.requestId),
    // The page goes to the reader, which drops one it no longer continues. A failure says so on the reader's edge.
    "t3.history": (e) =>
      void call(e.threadId, (c) => c.readHistory(e.threadId, e.cursor))
        .then(
          (page) => ctx.dispatch({ type: "t3.history", threadId: e.threadId, cursor: e.cursor, page }),
          (err) => {
            ctx.log(`history read failed: ${String(err)}`);
            ctx.dispatch({ type: "t3.history", threadId: e.threadId, cursor: e.cursor, page: null });
          },
        ),
    "t3.interrupt": (e) => void call(e.threadId, (c) => c.run(interrupt(e.threadId))).catch(failed("Stop failed")),
    "t3.read": (e) =>
      void call(e.threadId, (c) => c.readThread(e.threadId))
        .then((feed) => ctx.dispatch({ type: "t3.read", threadId: e.threadId, stop: e.stop, feed }))
        .catch(failed("Load failed")),
    "t3.respond": (e) => void call(e.threadId, (c) => c.run(respondToApproval(e.threadId, e.requestId, e.decision))).catch(failed("Answer failed")),
    "t3.settle": (e) => void call(e.threadId, (c) => c.run(settleThread(e.threadId))).catch(putBack(e.threadId, "Settle failed")),
    "t3.snooze": (e) => void call(e.threadId, (c) => c.run(snoozeThread(e.threadId, e.until))).catch(putBack(e.threadId, "Snooze failed")),
    "t3.subscribeSuggestion": (e) =>
      keep(e, clientFor(e.threadId).subscribeSuggestion(e.threadId, (suggestion) => ctx.dispatch({ type: "t3.suggestion", threadId: e.threadId, suggestion }))),
    "t3.subscribeThread": (e) => keep(e, clientFor(e.threadId).subscribeThread(e.threadId, (feed) => ctx.dispatch({ type: "t3.thread", feed }))),
    ...voiceDrivers(ctx, keep),
    "t3.visit": (e) => void call(e.threadId, (c) => c.run(markVisited(e.threadId, e.at))).catch((err) => ctx.log(`visit failed: ${String(err)}`)),
    "t3.move": (e) => {
      const target = e.to.id === HOME_MACHINE ? { label: e.to.label } : { environmentId: e.to.id, label: e.to.label };
      void call(e.threadId, (c) => moveThread(c, e.threadId, target))
        .then((outcome) => {
          if (outcome.kind === "refused") ctx.log(`move to ${outcome.to} refused: ${outcome.why}`);
          ctx.dispatch({ type: "notice", text: moveNotice(outcome) });
        })
        .catch(failed("Move failed"));
    },
    "t3po.undo": (e) => {
      const t3po = [...ctx.threads()].find((t) => t.id === e.threadId);
      if (!t3po) return ctx.dispatch({ type: "notice", text: "Nothing to undo" });
      void undoLaunches((t) => clientFor(t.id), t3po, [...ctx.threads()])
        .then((undone) => ctx.dispatch({ type: "t3po.undone", threadId: t3po.id, titles: undone.map(whereTitle) }))
        .catch(failed("Undo failed"));
    },
  };
}

export function run(drivers: Drivers, effect: Effect): void {
  (drivers[effect.type] as (e: Effect) => void)(effect);
}
