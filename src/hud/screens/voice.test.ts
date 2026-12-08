import { describe, expect, test } from "bun:test";
import type { Question } from "../../t3/types.ts";
import { PROBLEM_TEXT, type VoiceProblem } from "../../voice/problems.ts";
import { view } from "../loop.ts";
import { layout, patch } from "../page.ts";
import { top, type Destination, type Effect, type Msg, type State } from "../state.ts";
import { asking, finished, items, live, openFromNow, run, textOf, thread, working } from "./fixtures.ts";
import { G2 } from "../../surface/profile.ts";

const tap: Msg = { type: "tap", target: null };
const double: Msg = { type: "double" };
const hold: Msg = { type: "hold.start" };
const release: Msg = { type: "hold.end" };
const partial = (text: string, take = 1): Msg => ({ type: "voice.partial", take, text });
const final = (text: string, opts: { take?: number; autoSend?: boolean } = {}): Msg => ({ type: "voice.final", take: opts.take ?? 1, text, autoSend: opts.autoSend ?? false });
const revised = (text: string, take = 1): Msg => ({ type: "voice.revised", take, text });
const failed = (problem: VoiceProblem, take = 1): Msg => ({ type: "voice.failed", take, problem });
const tick: Msg = { type: "voice.tick", take: 1 };
const tapTarget = (state: State, label: string): Msg => ({ type: "tap", target: items(view(state)).find((i) => i.label === label)?.target ?? null });

/** The strip, with what the mic is doing after a bar when it says. */
const strip = (state: State) => {
  const s = view(state).strip;
  return s?.aside ? `${s.text} | ${s.aside}` : s?.text;
};
/** The words, then the hint under them. */
const screen = (state: State) => [textOf(view(state)), view(state).hint].filter(Boolean).join("\n\n");
const says = (effects: Effect[]) => effects.filter((e) => e.type === "say");
const wanted = (state: State) => [...state.issued.values()].map((e) => e.type);

const squash: Question = { id: "squash", header: "", question: "Squash?", options: [{ label: "Squash", value: "squash", description: "" }], multiSelect: false, allowCustomAnswer: true };

/** Listening to thread `a`, reached by tapping Talk in its card's menu on Now. */
function listeningToA() {
  const menu = run(live([finished("b"), finished("a")]), tap).state;
  return run(menu, tapTarget(menu, "Talk"));
}

describe("two ways in", () => {
  test("Talk on a card opens listening for that thread, and the ear gets names to spell", () => {
    const { state, effects } = listeningToA();
    expect(top(state)).toEqual({ kind: "voice", take: 1 });
    expect(strip(state)).toBe("-> web: a | REC");
    expect(screen(state)).toStartWith("Listening...");
    const listen = effects.find((e) => e.type === "voice.listen");
    expect(listen).toEqual({ type: "voice.listen", take: 1, hints: ["T-3PO", "web", "api", "remnant-decomposition", "a", "b"], context: [], revise: true });
  });

  test("a hold talks to where the screen points, with no hold code in the screen", () => {
    const to = (state: State): Destination | null => {
      const out = run(state, hold).state;
      return top(out).kind === "voice" ? out.voice!.to : null;
    };
    const now = live([finished("a"), asking("q"), working("w", 2)]);
    const withQuestion = run(now, { type: "t3.question", requestId: "q-q", questions: [squash] }).state;
    expect(to(withQuestion)).toEqual({ kind: "answer", threadId: "q", requestId: "q-q", questionId: "squash" });
    expect(to(run(withQuestion, { type: "scroll", edge: "bottom" }).state)).toEqual({ kind: "thread", threadId: "a" });
    const base = run(withQuestion, { type: "scroll", edge: "bottom" }, { type: "scroll", edge: "bottom" }).state;
    expect(to(base)).toEqual({ kind: "t3po" });
    expect(to(run(base, tap, tapTarget(run(base, tap).state, "Working")).state)).toEqual({ kind: "t3po" });

    const onThread = run(base, tap).state;
    const threadScreen = run(onThread, tapTarget(onThread, "Working"));
    const opened = run(threadScreen.state, tapTarget(threadScreen.state, "web: w")).state;
    expect(top(opened)).toEqual({ kind: "thread", threadId: "w" });
    expect(to(opened)).toEqual({ kind: "thread", threadId: "w" });

    const question = run(withQuestion, tap, { type: "tap", target: { kind: "card", threadId: "q", action: "open" } }).state;
    expect(top(question).kind).toBe("question");
    expect(to(question)).toEqual({ kind: "answer", threadId: "q", requestId: "q-q", questionId: "squash" });
  });

  test("nothing records on the pair screen", () => {
    const pairing = { ...live([]), nav: [{ kind: "pair", why: { kind: "unpaired" } }] as State["nav"] };
    expect(run(pairing, hold).state.nav).toEqual(pairing.nav);
  });

  test("the strip says when the words will steer a running turn, or answer a question", () => {
    const menu = run(live([working("w", 1)]), tap).state;
    const steer = run(menu, { type: "tap", target: { kind: "talk", to: { kind: "thread", threadId: "w" } } }).state;
    expect(strip(steer)).toBe("steer -> web: w | REC");
    const now = run(live([asking("q")]), { type: "t3.question", requestId: "q-q", questions: [squash] }).state;
    expect(strip(run(now, hold).state)).toBe("answer -> web: q | REC");
  });
});

describe("listening", () => {
  test("the words replace each other in place, newest in view", () => {
    const { state } = listeningToA();
    const one = run(state, partial("also add")).state;
    const two = run(one, partial("also add a test for the zero tax case")).state;
    expect(textOf(view(two))).toBe("also add a test for the zero tax case");
    expect(patch(layout(view(one), G2), layout(view(two), G2)).kind).toBe("upgrade");
    const long = run(two, partial("word ".repeat(400))).state;
    expect(screen(long).split("\n").length).toBeLessThanOrEqual(9);
  });
});

describe("ending", () => {
  test("a tap ends it: the mic closes and the ear writes the final text", () => {
    const { state, effects } = run(listeningToA().state, partial("ship it"), tap);
    expect(effects).toEqual([{ type: "voice.end", take: 1 }]);
    expect(strip(state)).toBe("-> web: a | ...");
    expect(textOf(view(state))).toBe("ship it");
    expect(wanted(state)).toEqual(["voice.listen"]);
  });

  test("a release that arrives always ends a held take, and the hint asks for it only when releases are known to arrive", () => {
    const answers = (release: boolean): Msg => ({ type: "hardware", hardware: { ...G2.hardware, release } });
    const held = (release: boolean) => run(live([finished("a")]), answers(release), hold, partial("ship it")).state;
    expect(screen(held(true))).toEndWith("Let go when done. Double tap cancels.");
    expect(screen(held(false))).toEndWith("Tap when done. Double tap cancels.");
    for (const release_ of [true, false]) expect(run(held(release_), release).effects).toEqual([{ type: "voice.end", take: 1 }]);
    // A take started by a row has no hold to let go of, so a stray release does not end it.
    expect(run(listeningToA().state, answers(true), release).effects).toEqual([]);
  });

  test("the ear ending it after silence or at its cap needs no gesture, and the mic is let go", () => {
    const { state, effects } = run(listeningToA().state, partial("ship it"), final("Ship it."));
    expect(effects).toContainEqual({ type: "cancel", effect: expect.objectContaining({ type: "voice.listen", take: 1 }) });
    expect(strip(state)).toBe("-> web: a");
    expect(screen(state)).toBe("Ship it.\n\nTap sends. Double tap cancels.");
  });

  test("a double tap cancels while listening, while ending, or on the final text, and nothing is sent", () => {
    const start = listeningToA().state;
    for (const before of [[], [tap], [final("Ship it.")]] as Msg[][]) {
      const { state, effects } = run(start, ...before, double);
      expect(state.nav.map((s) => s.kind)).toEqual(["home", "card"]);
      expect(state.voice).toBeNull();
      expect(says(effects)).toEqual([]);
      expect(view(state).strip?.aside).toBe("Cancelled");
    }
  });

  test("the page going to the background cancels a recording", () => {
    const { state, effects } = run(listeningToA().state, partial("ship"), { type: "app.hidden" });
    expect(top(state).kind).toBe("card");
    expect(effects).toContainEqual({ type: "cancel", effect: expect.objectContaining({ type: "voice.listen" }) });
  });
});

describe("confirm, then send", () => {
  test("a tap sends the words to the destination and goes back to where the operator was", () => {
    const { state, effects } = run(listeningToA().state, tap, final(" Also add a test for the zero tax case. "), tap);
    expect(says(effects)).toEqual([{ type: "say", to: { kind: "thread", threadId: "a" }, text: "Also add a test for the zero tax case." }]);
    expect(state.nav.map((s) => s.kind)).toEqual(["home", "card"]);
    expect(view(state).strip?.aside).toBe("Sent");
  });

  test("talking again records over the final text, and a late transcript of the first take is dropped", () => {
    const heard = run(listeningToA().state, final("Ship it.")).state;
    const again = run(heard, hold);
    expect(again.state.nav.map((s) => s.kind)).toEqual(["home", "card", "voice"]);
    expect(top(again.state)).toEqual({ kind: "voice", take: 2 });
    expect(again.effects).toContainEqual(expect.objectContaining({ type: "voice.listen", take: 2 }));
    const late = run(again.state, partial("stale", 1), final("Stale.", { take: 1 })).state;
    expect(screen(late)).toStartWith("Listening...");
    expect(screen((run(late, final("Ship it now.", { take: 2 })).state))).toStartWith("Ship it now.");
  });

  test("an empty or noise-only result says so, sends nothing, and a tap tries again", () => {
    for (const noise of ["", "  ", "Um.", "uh, hmm..."]) {
      const { state, effects } = run(listeningToA().state, final(noise), tap);
      expect(says(effects)).toEqual([]);
      expect(top(state)).toEqual({ kind: "voice", take: 2 });
    }
    const empty = run(listeningToA().state, final("Um.")).state;
    expect(screen(empty)).toStartWith("Heard nothing. Nothing was sent.");
    expect(run(empty, double).state.nav.map((s) => s.kind)).toEqual(["home", "card"]);
  });

  test("the ear's correction replaces the final in place, and a tap sends what is shown", () => {
    const raw = run(listeningToA().state, final("Open ear client dot ts.")).state;
    expect(screen(raw)).toStartWith("Open ear client dot ts.");
    const fixed = run(raw, revised("Open earClient.ts."));
    expect(screen(fixed.state)).toStartWith("Open earClient.ts.");
    expect(says(run(fixed.state, tap).effects)).toEqual([{ type: "say", to: { kind: "thread", threadId: "a" }, text: "Open earClient.ts." }]);
  });

  test("a correction that comes too late, or for another take, changes nothing", () => {
    const sent = run(listeningToA().state, final("Ship it."), tap).state;
    expect(run(sent, revised("Ship it!")).state).toEqual(sent);
    const again = run(listeningToA().state, final("Ship it."), hold).state;
    expect(run(again, revised("Ship it!", 1)).state).toEqual(again);
  });

  test("words to a thread ask the ear for a correction, words to T-3PO do not", () => {
    const listen = (state: State) => [...state.issued.values()].find((e) => e.type === "voice.listen");
    expect(listen(listeningToA().state)).toMatchObject({ revise: true });
    expect(listen(run(live([]), hold).state)).toMatchObject({ revise: false });
  });

  test("a spoken answer answers the question, and moves on to the next one that asks", () => {
    const now = run(live([asking("q"), asking("r")]), { type: "t3.question", requestId: "q-q", questions: [squash] }, { type: "t3.question", requestId: "q-r", questions: [squash] }).state;
    const card = run(now, tap, { type: "tap", target: { kind: "card", threadId: "r", action: "open" } }).state;
    const { state, effects } = run(card, tapTarget(card, "Say it"), final("Keep them separate."), tap);
    expect(says(effects)).toEqual([{ type: "say", to: { kind: "answer", threadId: "r", requestId: "q-r", questionId: "squash" }, text: "Keep them separate." }]);
    expect(top(state)).toEqual({ kind: "question", threadId: "q", requestId: "q-q", picked: [], full: false });
    expect(state.answered.has("q-r")).toBe(true);
  });
});

describe("where a send lands", () => {
  /** Thread `a` open from Working, then its Actions. */
  const onActions = () => {
    const now = live([working("a", 5)]);
    return run(now, ...openFromNow(now, "a"), tap).state;
  };

  test("words sent from Actions land on the Thread, as a tapped quick reply does", () => {
    const actions = onActions();
    expect(top(actions).kind).toBe("actions");
    const sent = run(actions, tapTarget(actions, "Talk"), final("also add a test"), tap).state;
    expect(top(sent)).toEqual({ kind: "thread", threadId: "a" });
  });

  test("words sent from Quick reply land on the Thread too", () => {
    const actions = onActions();
    const quick = run(actions, tapTarget(actions, "Quick reply")).state;
    expect(top(quick).kind).toBe("quick");
    const sent = run(quick, hold, final("also add a test"), tap).state;
    expect(top(sent)).toEqual({ kind: "thread", threadId: "a" });
  });

  test("words sent from a card's menu still go back to Now", () => {
    const sent = run(listeningToA().state, final("commit it"), tap).state;
    expect(top(sent).kind).toBe("card");
  });
});

describe("sending without confirming", () => {
  const heard = (to: "thread" | "t3po") => {
    const start = to === "thread" ? listeningToA().state : run(live([]), hold).state;
    return run(start, final("Run the tests.", { autoSend: true }));
  };

  test("the final text counts down two seconds, visibly, then sends itself", () => {
    const { state } = heard("thread");
    expect(screen(state)).toBe("Run the tests.\n\nSends in 2. Double tap cancels.");
    expect(wanted(state)).toEqual(["voice.countdown"]);
    const one = run(state, tick).state;
    expect(screen(one)).toEndWith("Sends in 1. Double tap cancels.");
    const sent = run(one, tick);
    expect(says(sent.effects)).toEqual([{ type: "say", to: { kind: "thread", threadId: "a" }, text: "Run the tests." }]);
    expect(sent.effects).toContainEqual({ type: "cancel", effect: { type: "voice.countdown", take: 1, text: "Run the tests." } });
    expect(top(sent.state).kind).toBe("card");
  });

  test("a double tap in the countdown cancels, and a tap sends at once", () => {
    const cancelled = run(heard("thread").state, tick, double);
    expect(says(cancelled.effects)).toEqual([]);
    expect(top(cancelled.state).kind).toBe("card");
    expect(says(run(heard("thread").state, tap).effects)).toHaveLength(1);
  });

  test("a correction that changes the words starts the countdown again, so they show two seconds before they go", () => {
    const one = run(heard("thread").state, tick).state;
    const corrected = run(one, revised("Run the tests again."));
    // The timer starts over with the new words, not on the old one's next second.
    expect(corrected.effects.filter((e) => e.type === "voice.countdown")).toHaveLength(1);
    const fixed = corrected.state;
    expect(screen(fixed)).toBe("Run the tests again.\n\nSends in 2. Double tap cancels.");
    expect(says(run(fixed, tick).effects)).toEqual([]);
    expect(says(run(fixed, tick, tick).effects)).toEqual([{ type: "say", to: { kind: "thread", threadId: "a" }, text: "Run the tests again." }]);
    expect(screen(run(one, revised("Run the tests.")).state)).toEndWith("Sends in 1. Double tap cancels.");
  });

  test("words to T-3PO always wait for a tap", () => {
    const { state } = heard("t3po");
    expect(screen(state)).toEndWith("Tap sends. Double tap cancels.");
    expect(wanted(state)).toEqual([]);
    expect(says(run(state, tick, tick, tick).effects)).toEqual([]);
  });

  test("in the background the countdown stops and waits for a tap", () => {
    const { state } = run(heard("thread").state, { type: "app.hidden" }, tick, tick);
    expect(top(state).kind).toBe("voice");
    expect(screen(state)).toEndWith("Tap sends. Double tap cancels.");
  });
});

describe("when it cannot work", () => {
  test("each failure says what is wrong and what to do, nothing records, and nothing is sent", () => {
    for (const problem of ["no-ear", "unreachable", "refused", "mic", "silent", "failed"] as VoiceProblem[]) {
      const { state, effects } = run(listeningToA().state, failed(problem));
      expect(screen(state)).toBe(`${PROBLEM_TEXT[problem]}\nNothing was recorded.\n\nDouble tap goes back.`);
      expect(strip(state)).toBe("-> web: a");
      expect(effects).toContainEqual({ type: "cancel", effect: expect.objectContaining({ type: "voice.listen" }) });
      expect(says(run(state, double).effects)).toEqual([]);
    }
    expect(PROBLEM_TEXT["no-ear"]).toBe("No ear. Set it up on your phone.");
  });
});

describe("the recording never outlives its screen", () => {
  test("screens put back over a recording drop it, so it never records again when uncovered", () => {
    const { state } = listeningToA();
    const covered = run(state, { type: "nav.restore", screens: [{ kind: "thread", threadId: "b" }] });
    expect(covered.state.voice).toBeNull();
    expect(covered.effects).toContainEqual({ type: "cancel", effect: expect.objectContaining({ type: "voice.listen" }) });
    const uncovered = run(covered.state, double).state;
    expect(uncovered.nav.map((s) => s.kind)).toEqual(["home", "card"]);
  });

  test("a voice screen saved before a cold start does not come back", () => {
    const fresh = live([thread("a")]);
    expect(run(fresh, { type: "nav.restore", screens: [{ kind: "card", threadId: "a" }, { kind: "voice", take: 1 }] }).state.nav.map((s) => s.kind)).toEqual(["home", "card"]);
  });
});

describe("an address at the start goes to T-3PO, from any screen", () => {
  test("the strip turns to T-3PO the moment the address is heard, and the phrase leaves the words shown", () => {
    const listening = listeningToA().state;
    expect(strip(run(listening, partial("Hey")).state)).toBe("-> web: a | REC");
    const named = run(listening, partial("Hey T three PO")).state;
    expect(strip(named)).toBe("-> T-3PO | REC");
    expect(screen(named)).toStartWith("Listening...");
    const words = run(listening, partial("Hey T three PO start a thread")).state;
    expect(screen(words)).toStartWith("start a thread\n");
  });

  test("the final shows its destination before it goes, and a tap sends the words after the phrase to T-3PO", () => {
    const heard = run(listeningToA().state, final("Hey T-3PO, start a thread to fix the oauth redirect."));
    expect(strip(heard.state)).toBe("-> T-3PO");
    expect(screen(heard.state)).toStartWith("start a thread to fix the oauth redirect.");
    expect(says(heard.effects)).toEqual([]);
    const { effects } = run(heard.state, tap);
    expect(says(effects)).toEqual([{ type: "say", to: { kind: "t3po" }, text: "start a thread to fix the oauth redirect." }]);
  });

  test("words with no address go where they were going, untouched", () => {
    const { effects } = run(listeningToA().state, final("Tell T-3PO to stop."), tap);
    expect(says(effects)).toEqual([{ type: "say", to: { kind: "thread", threadId: "a" }, text: "Tell T-3PO to stop." }]);
  });

  test("an address on a question goes to T-3PO and answers nothing", () => {
    const now = run(live([asking("q")]), { type: "t3.question", requestId: "q-q", questions: [squash] }).state;
    const { state, effects } = run(now, hold, final("T-3PO, what's running?"), tap);
    expect(says(effects)).toEqual([{ type: "say", to: { kind: "t3po" }, text: "what's running?" }]);
    expect(state.answered.has("q-q")).toBe(false);
  });

  test("the operator's own phrases decide, once the gateway sends them", () => {
    const jarvis = run(listeningToA().state, { type: "wake", phrases: ["Hey Jarvis"] }).state;
    expect(strip(run(jarvis, final("Hey Jarvis, pause the deploy")).state)).toBe("-> T-3PO");
    expect(strip(run(jarvis, final("Hey T-3PO, pause the deploy")).state)).toBe("-> web: a");
  });

  test("an address heard on a countdown stops it: words to T-3PO always wait for a tap", () => {
    const counting = run(listeningToA().state, final("Hey T-3PO, start it", { autoSend: true })).state;
    expect(screen(counting)).toEndWith("Tap sends. Double tap cancels.");
    const revisedInto = run(listeningToA().state, final("Hay tee three po start it", { autoSend: true }), revised("Hey T-3PO, start it")).state;
    expect(screen(revisedInto)).toEndWith("Tap sends. Double tap cancels.");
    expect(says(run(revisedInto, tick, tick, tick).effects)).toEqual([]);
  });

  test("a bare address opens a take for T-3PO and sends nothing", () => {
    const { state, effects } = run(listeningToA().state, final("Hey T-3PO."));
    expect(says(effects)).toEqual([]);
    expect(state.voice).toMatchObject({ id: 2, to: { kind: "t3po" }, phase: { kind: "listening" } });
    expect(strip(state)).toBe("-> T-3PO | REC");
    expect(effects).toContainEqual(expect.objectContaining({ type: "voice.listen", take: 2, revise: false }));
  });

  test("the ear is told the phrases' names, so it learns to spell them", () => {
    const jarvis = run(live([]), { type: "wake", phrases: ["Hey Jarvis", "T-3PO"] }).state;
    const listen = run(jarvis, hold).effects.find((e) => e.type === "voice.listen");
    expect(listen).toMatchObject({ hints: expect.arrayContaining(["Jarvis", "T-3PO"]) });
  });
});
