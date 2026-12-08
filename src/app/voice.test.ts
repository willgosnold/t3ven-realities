// The mic and the ear through the real loop and the real drivers, with a fake transcriber and a
// fake mic: every way a take can end leaves the mic closed and the ear's session over.
import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import type { Ear } from "../config/ear.ts";
import { update } from "../hud/loop.ts";
import { finished, live } from "../hud/screens/fixtures.ts";
import { initialState, top, type Effect, type Msg, type State } from "../hud/state.ts";
import type { T3Client } from "../t3/client.ts";
import type { VoiceProblem } from "../voice/problems.ts";
import { TranscriberError, type OpenOptions, type Transcriber, type TranscriberErrorKind } from "../voice/transcriber.ts";
import { createDrivers, run } from "./drivers.ts";
import { createStreams } from "../surface/surface.ts";
import { VOICE_LIMITS } from "./voice.ts";

const FRAME = new Uint8Array(3200);

interface FakeSession {
  options: OpenOptions;
  frames: number;
  ended: boolean;
  cancelled: boolean;
  /** The ear sent its final text or an error. */
  settled: boolean;
  final(text: string): void;
  error(kind: Exclude<TranscriberErrorKind, "cancelled">): void;
}

/** The app with fakes at its edges. `micOk: false` makes the glasses refuse the mic. */
function app(opts: { ear?: Ear | null; micOk?: boolean; autoSend?: boolean; earLater?: { ready: boolean } } = {}) {
  let state: State = live([finished("a")]);
  const mic: boolean[] = [];
  const sessions: FakeSession[] = [];
  const said: Effect[] = [];
  const streams = createStreams();
  const transcriber: Transcriber = {
    open(options = {}) {
      let resolve!: (r: { text: string }) => void;
      let reject!: (e: unknown) => void;
      const result = new Promise<{ text: string }>((res, rej) => ((resolve = res), (reject = rej)));
      result.catch(() => {});
      const s: FakeSession = {
        options, frames: 0, ended: false, cancelled: false, settled: false,
        final(text) {
          if (s.settled || s.cancelled) return;
          s.settled = true;
          options.onFinal?.(text);
          resolve({ text });
        },
        error(kind) {
          if (s.settled || s.cancelled) return;
          s.settled = true;
          const e = new TranscriberError(kind, kind);
          options.onError?.(e);
          reject(e);
        },
      };
      sessions.push(s);
      return {
        push: () => void (!s.ended && !s.settled && !s.cancelled && s.frames++),
        end: () => ((s.ended = true), result),
        cancel: () => {
          if (s.settled || s.cancelled) return;
          s.cancelled = true;
          reject(new TranscriberError("cancelled", "cancelled"));
        },
      };
    },
  };
  const client = {
    sendMessage: async () => ({ messageId: "m", delivery: "started" }),
    run: async () => ({}),
    readThread: () => new Promise(() => {}),
    subscribeThread: () => () => {},
    subscribeSuggestion: () => () => {},
  } as unknown as T3Client;
  const drivers = createDrivers({
    digests: { watch: () => () => {}, reset() {} },
    autoSend: opts.autoSend ?? false,
    exit: () => {},
    client,
    dispatch,
    log: () => {},
    mic: async (on) => {
      mic.push(on);
      return opts.micOk ?? true;
    },
    streams,
    threads: () => [],
    t3poName: "T-3PO",
    transcriber: () => (opts.ear === null ? null : transcriber),
    ear: () => (opts.ear === null || opts.earLater?.ready === false ? null : transcriber),
  });
  function dispatch(msg: Msg) {
    const step = update(state, msg);
    state = step.state;
    for (const effect of step.effects) {
      if (effect.type === "say") said.push(effect);
      run(drivers, effect);
    }
  }
  return {
    dispatch,
    get state() {
      return state;
    },
    mic,
    sessions,
    said,
    speak: (frames = 3) => {
      for (let i = 0; i < frames; i++) streams.audio.emit(FRAME);
    },
    /** What the shell does when the phone pairs again: end everything the screens kept running. */
    reset: () => {
      for (const effect of state.issued.values()) run(drivers, { type: "cancel", effect });
      state = initialState();
    },
    session: () => sessions.at(-1)!,
  };
}

type App = ReturnType<typeof app>;

/** Lets promise callbacks and microtasks run. */
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

/** Starts a take with a hold on Now, which talks to the card's thread, and says a few frames. */
async function talking(a: App) {
  a.dispatch({ type: "hold.start" });
  await settle();
  a.speak();
}

/** The mic is off, no frame reaches the ear any more, and the ear's session ended or was cancelled. */
function released(a: App) {
  expect(a.mic.filter((on) => on).length).toBe(a.mic.filter((on) => !on).length);
  if (a.mic.length) expect(a.mic.at(-1)).toBe(false);
  const frames = a.sessions.map((s) => s.frames);
  a.speak();
  expect(a.sessions.map((s) => s.frames)).toEqual(frames);
  for (const s of a.sessions) expect(s.ended || s.cancelled || s.settled).toBe(true);
  expect([...a.state.issued.values()].filter((e) => e.type === "voice.listen")).toEqual([]);
}

const PATHS: [string, (a: App) => Promise<void>, { ear?: Ear | null; micOk?: boolean }?][] = [
  ["a tap, then the final text", async (a) => {
    a.dispatch({ type: "tap", target: null });
    a.session().final("Ship it.");
  }],
  ["a release, then the final text", async (a) => {
    a.dispatch({ type: "hold.end" });
    a.session().final("Ship it.");
  }],
  ["the ear ends it after silence", async (a) => a.session().final("Ship it.")],
  ["the cap, with no gesture at all", async (a) => {
    jest.advanceTimersByTime(VOICE_LIMITS.maxTakeMs);
    expect(a.session().ended).toBe(true);
    a.session().final("Ship it.");
  }],
  ["a double tap while listening", async (a) => a.dispatch({ type: "double" })],
  ["a double tap while the final text is on its way", async (a) => {
    a.dispatch({ type: "tap", target: null });
    a.dispatch({ type: "double" });
  }],
  ["the ear fails", async (a) => a.session().error("failed")],
  ["the ear is unreachable", async (a) => a.session().error("unreachable")],
  ["the ear refuses the secret", async (a) => a.session().error("unauthorized")],
  ["the mic does not open", async () => {}, { micOk: false }],
  ["no ear is set up", async () => {}, { ear: null }],
  ["the ear never sends the final text", async (a) => {
    a.dispatch({ type: "tap", target: null });
    jest.advanceTimersByTime(VOICE_LIMITS.finalWaitMs);
  }],
  ["the app goes to the background", async (a) => a.dispatch({ type: "app.hidden" })],
  ["restored screens cover it", async (a) => a.dispatch({ type: "nav.restore", screens: [{ kind: "thread", threadId: "a" }] })],
  ["the phone pairs again", async (a) => a.reset()],
  ["talking again over the final text, then cancelling", async (a) => {
    a.session().final("Ship it.");
    a.dispatch({ type: "hold.start" });
    await settle();
    a.speak();
    a.dispatch({ type: "double" });
  }],
  ["the final text is sent", async (a) => {
    a.session().final("Ship it.");
    a.dispatch({ type: "tap", target: null });
  }],
];

describe("the mic is released", () => {
  for (const [name, path, opts] of PATHS) {
    test(name, async () => {
      const a = app(opts);
      await talking(a);
      await path(a);
      await settle();
      released(a);
    });
  }

  test("while it records, the mic is on and the frames reach the ear", async () => {
    const a = app();
    await talking(a);
    expect(a.mic).toEqual([true]);
    expect(a.session().frames).toBe(3);
    expect(a.session().options.hints).toContain("T-3PO");
  });
});

describe("what reaches the screen", () => {
  test("partials, then the final text with the phone's setting", async () => {
    const a = app({ autoSend: true });
    await talking(a);
    a.session().options.onPartial?.("ship");
    expect(a.state.voice?.phase).toEqual({ kind: "listening", words: "ship" });
    a.session().final("Ship it.");
    expect(a.state.voice?.phase).toEqual({ kind: "heard", text: "Ship it.", sendsIn: 2 });
    jest.advanceTimersByTime(2 * VOICE_LIMITS.tickMs);
    expect(a.said).toEqual([{ type: "say", to: { kind: "thread", threadId: "a" }, text: "Ship it." }]);
    expect(top(a.state).kind).toBe("home");
  });

  test("the ear's correction after the final replaces it, and the session waits for it uncancelled", async () => {
    const a = app();
    await talking(a);
    expect(a.session().options.revise).toBe(true);
    a.session().final("Open ear client dot ts.");
    expect(a.session().cancelled).toBe(false);
    a.session().options.onRevised?.("Open earClient.ts.");
    expect(a.state.voice?.phase).toEqual({ kind: "heard", text: "Open earClient.ts.", sendsIn: null });
  });

  test("each failure says why, and nothing records without an ear", async () => {
    const cases: [Parameters<typeof app>[0], ((a: App) => void) | null, VoiceProblem][] = [
      [{ ear: null }, null, "no-ear"],
      [{ micOk: false }, null, "mic"],
      [{}, (a) => a.session().error("unauthorized"), "refused"],
      [{}, (a) => a.session().error("unreachable"), "unreachable"],
    ];
    for (const [opts, then, problem] of cases) {
      const a = app(opts);
      await talking(a);
      then?.(a);
      await settle();
      expect(a.state.voice?.phase).toEqual({ kind: "failed", problem });
      if (problem === "no-ear") expect([a.mic, a.sessions]).toEqual([[], []]);
    }
  });
});

describe("listening for the name while the display is awake", () => {
  const on: Msg[] = [{ type: "hardware", hardware: { glyphs: false, hold: true, levels: false, openMic: true, rebuild: false, release: true, update: false } }, { type: "listen.name", on: true }];

  test("the mic opens for the ear's wake mode, and the frames go to it", async () => {
    const a = app();
    for (const m of on) a.dispatch(m);
    await settle();
    expect(a.session().options.wake?.phrases).toEqual(["Hey T-3PO", "T-3PO"]);
    expect(a.mic).toEqual([true]);
    a.speak(4);
    expect(a.session().frames).toBe(4);
  });

  test("the name heard: the same session and the same open mic become a take for T-3PO", async () => {
    const a = app();
    for (const m of on) a.dispatch(m);
    await settle();
    const s = a.session();
    s.options.wake!.onWoke();
    await settle();
    expect(top(a.state).kind).toBe("voice");
    expect(a.state.voice).toMatchObject({ to: { kind: "t3po" }, woke: true });
    expect(a.sessions).toHaveLength(1);
    expect(a.mic).toEqual([true]);
    s.options.onPartial?.("Hey T-3PO, what is running");
    expect(a.state.voice?.phase).toEqual({ kind: "listening", words: "Hey T-3PO, what is running" });
    a.speak(2);
    expect(s.frames).toBe(2);
    a.dispatch({ type: "tap", target: null });
    expect(s.ended).toBe(true);
    expect(a.mic).toEqual([true, false]);
    s.final("Hey T-3PO, what is running?");
    await settle();
    a.dispatch({ type: "tap", target: null });
    expect(a.said).toEqual([{ type: "say", to: { kind: "t3po" }, text: "what is running?" }]);
  });

  test("listening asked for before the ear is known starts once it is, and opens no mic until then", async () => {
    const later = { ready: false };
    const a = app({ earLater: later });
    for (const m of on) a.dispatch(m);
    await settle();
    expect(a.sessions).toHaveLength(0);
    expect(a.mic).toEqual([]);
    later.ready = true;
    jest.advanceTimersByTime(1_000);
    await settle();
    expect(a.session().options.wake).toBeDefined();
    expect(a.mic).toEqual([true]);
  });

  test("rest closes the mic and ends the ear's session", async () => {
    const a = app();
    for (const m of [...on, { type: "rest.settings", settings: { afterMs: 10_000, count: true } } as Msg]) a.dispatch(m);
    await settle();
    const s = a.session();
    a.dispatch({ type: "rest.due", id: a.state.rest.id });
    expect(s.cancelled).toBe(true);
    expect(a.mic.at(-1)).toBe(false);
  });

  test("a hold takes the mic over: the wake session ends and the take has its own", async () => {
    const a = app();
    for (const m of on) a.dispatch(m);
    await settle();
    const s = a.session();
    a.dispatch({ type: "hold.start" });
    await settle();
    expect(s.cancelled).toBe(true);
    expect(a.sessions).toHaveLength(2);
    expect(a.session().options.wake).toBeUndefined();
  });
});
