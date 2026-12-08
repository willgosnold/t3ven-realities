// Voice: the words while the operator speaks, then the final text with where it goes. Tap sends,
// double tap cancels, hold records over it. The body is one text container from the first word
// to the send, so every change is a text update in place.
import { addressOf } from "../../voice/address.ts";
import { PROBLEM_TEXT } from "../../voice/problems.ts";
import { notify } from "../notice.ts";
import { answer, backToThread, destinationLabel, nextQuestion, talk } from "../open.ts";
import { grid, type Grid } from "../page.ts";
import { attention } from "../shell.ts";
import { pop, top, type Destination, type Effect, type Msg, type Screen, type ScreenModule, type State, type Step, type Take, type TakePhase } from "../state.ts";
import { fold, paginate, wrap } from "../text.ts";

type Voice = Extract<Screen, { kind: "voice" }>;

/** Seconds the final text shows before it sends itself, when the operator turned that on. */
export const COUNTDOWN_S = 2;

/** Filler the ear writes for a cough or a breath. A result of only these is nothing heard. */
const NOISE = /\b(?:a+h+|e+r+m*|h+m+|m+h*m*|o+h+|u+h+|u+m+)\b/gi;

export const heardNothing = (text: string): boolean => !/[a-z0-9]/i.test(text.replace(NOISE, ""));

/** `answer ->` for a question, `steer ->` when the words will land in a running turn, else `->`. */
function arrow(state: State, to: Destination): string {
  if (to.kind === "answer") return "answer ->";
  const t = to.kind === "thread" ? state.shell.threads.get(to.threadId) : undefined;
  return t && attention(t).glyph === ">" ? "steer ->" : "->";
}

/**
 * Where the words go and what of them goes: an address at their start sends the rest to T-3PO,
 * whatever screen the take began on. Derived from the words every time, so the strip turns the
 * moment the ear hears the name, and a correction can turn it either way.
 */
function aimed(state: State, take: Take, words: string): { to: Destination; text: string } {
  const a = addressOf(words, state.wake);
  return a.to === "t3po" ? { to: { kind: "t3po" }, text: a.text } : { to: take.to, text: words };
}

/** The words a phase holds, raw. */
const wordsOf = (phase: TakePhase): string => (phase.kind === "listening" || phase.kind === "ending" ? phase.words : phase.kind === "heard" ? phase.text : "");

/** The strip's aside: whether the mic is open. */
const MIC: Record<TakePhase["kind"], string> = { empty: "", ending: "...", failed: "", heard: "", listening: "REC" };

/** The last lines of what the operator is saying, so the newest words are always in view. */
const tail = (g: Grid, words: string) => wrap(fold(words, g.glyphs), g.body.width).slice(-g.body.hinted).join("\n");

/** The final text, as much as fits above the hint. */
const head = (g: Grid, text: string) => paginate(fold(text, g.glyphs), g.body.width, g.body.hinted, g.maxText)[0]!;

/**
 * The words on the page, and the gestures under them. A held take asks the operator to let go
 * only when releases are known to arrive; a tap ends any take either way.
 */
function face(g: Grid, take: Take, words: string, release: boolean): { text: string; hint: string } {
  const phase = take.phase;
  switch (phase.kind) {
    case "listening":
      return { text: words ? tail(g, words) : "Listening...", hint: take.held && release ? "Let go when done. Double tap cancels." : "Tap when done. Double tap cancels." };
    case "ending":
      return { text: tail(g, words) || "...", hint: "Double tap cancels." };
    case "heard":
      return { text: head(g, words), hint: phase.sendsIn === null ? "Tap sends. Double tap cancels." : `Sends in ${phase.sendsIn}. Double tap cancels.` };
    case "empty":
      return { text: "Heard nothing. Nothing was sent.", hint: "Tap to try again. Double tap goes back." };
    case "failed":
      return { text: `${PROBLEM_TEXT[phase.problem]}\nNothing was recorded.`, hint: "Double tap goes back." };
  }
}

const withPhase = (state: State, take: Take, phase: TakePhase): State => ({ ...state, voice: { ...take, phase } });

/** Off the screen with nothing sent. */
function close(state: State, word?: string): Step {
  const step = { state: { ...pop(state), voice: null }, effects: [] };
  return word ? notify(step, word) : step;
}

/**
 * Where the operator lands once the words leave: back where they were, or on the thread's own
 * screen when it is under Actions or Quick reply, as a tapped quick reply does.
 */
function landing(state: State, to: Destination): State {
  const onStack = to.kind === "thread" && state.nav.some((s) => s.kind === "thread" && s.threadId === to.threadId);
  return onStack ? backToThread(state, to.threadId) : state;
}

/** The words go out, to T-3PO when they start with an address. An answer moves on to the next question. A bare address listens again, for T-3PO. */
function send(state: State, take: Take, words: string): Step {
  const { to, text } = aimed(state, take, words);
  if (!text) return talk(state, to);
  const closed: State = { ...landing(pop(state), to), voice: null };
  const say: Effect = { type: "say", to, text, ...(take.offered && { offered: true }) };
  if (to.kind !== "answer") return notify({ state: closed, effects: [say] }, "Sent");
  const answered = answer(closed, to.requestId);
  const below = top(answered);
  const next = below.kind === "question" && below.requestId === to.requestId ? nextQuestion(answered, to.threadId) : { state: answered, effects: [] };
  return notify({ state: next.state, effects: [say, ...next.effects] }, "Sent");
}

/** The operator is done talking: the mic closes and the ear writes the final text. */
const end = (state: State, take: Take, words: string): Step => ({
  state: withPhase(state, take, { kind: "ending", words }),
  effects: [{ type: "voice.end", take: take.id }],
});

/** What the ear reports, for the take it belongs to. */
function heard(state: State, take: Take, msg: Msg): Step | null {
  if (!("take" in msg) || msg.take !== take.id) return null;
  const phase = take.phase;
  const recording = phase.kind === "listening" || phase.kind === "ending";
  switch (msg.type) {
    case "voice.partial":
      return recording ? { state: withPhase(state, take, { ...phase, words: msg.text } as TakePhase), effects: [] } : null;
    case "voice.final": {
      if (!recording) return null;
      if (heardNothing(msg.text)) return { state: withPhase(state, take, { kind: "empty" }), effects: [] };
      const text = msg.text.trim();
      const { to, text: words } = aimed(state, take, text);
      if (to.kind === "t3po" && !words) return talk(state, to);
      // T-3PO can start work with full access, so it always waits for a tap.
      const sendsIn = msg.autoSend && to.kind !== "t3po" ? COUNTDOWN_S : null;
      return { state: withPhase(state, take, { kind: "heard", text, sendsIn }), effects: [] };
    }
    case "voice.revised": {
      if (phase.kind !== "heard" || heardNothing(msg.text)) return null;
      const text = msg.text.trim();
      // New words get the whole countdown, so nothing sends that showed for less than it. Words that now name T-3PO wait for a tap.
      const sendsIn = aimed(state, take, text).to.kind === "t3po" ? null : phase.sendsIn !== null && text !== phase.text ? COUNTDOWN_S : phase.sendsIn;
      return { state: withPhase(state, take, { ...phase, text, sendsIn }), effects: [] };
    }
    case "voice.failed":
      return recording ? { state: withPhase(state, take, { kind: "failed", problem: msg.problem }), effects: [] } : null;
    case "voice.tick":
      if (phase.kind !== "heard" || phase.sendsIn === null) return null;
      return phase.sendsIn > 1 ? { state: withPhase(state, take, { ...phase, sendsIn: phase.sendsIn - 1 }), effects: [] } : send(state, take, phase.text);
  }
  return null;
}

function gesture(state: State, take: Take, msg: Msg): Step {
  const phase = take.phase;
  const nothing = { state, effects: [] };
  switch (phase.kind) {
    case "listening":
      if (msg.type === "tap" || (msg.type === "hold.end" && take.held)) return end(state, take, phase.words);
      if (msg.type === "double" || msg.type === "app.hidden") return close(state, "Cancelled");
      return nothing;
    case "ending":
      return msg.type === "double" || msg.type === "app.hidden" ? close(state, "Cancelled") : nothing;
    case "heard":
      if (msg.type === "tap") return send(state, take, phase.text);
      if (msg.type === "double") return close(state, "Cancelled");
      if (msg.type === "hold.start") return talk(state, take.to, msg);
      // The page may sleep in the background, so a countdown there would send late. It waits for a tap.
      if (msg.type === "app.hidden" && phase.sendsIn !== null) return { state: withPhase(state, take, { ...phase, sendsIn: null }), effects: [] };
      return nothing;
    case "empty":
    case "failed":
      if (msg.type === "tap" || msg.type === "hold.start") return talk(state, take.to, msg);
      if (msg.type === "double") return close(state);
      return nothing;
  }
}

export const voice: ScreenModule<Voice> = {
  view(state) {
    const take = state.voice!;
    const { to, text: words } = aimed(state, take, wordsOf(take.phase));
    const { text, hint } = face(grid(state.profile), take, words, state.profile.hardware.release);
    return { strip: { text: `${arrow(state, to)} ${destinationLabel(state, to)}`, aside: MIC[take.phase.kind] }, body: { kind: "text", text }, hint };
  },

  update(state, _s, msg) {
    const take = state.voice!;
    return heard(state, take, msg) ?? gesture(state, take, msg);
  },

  alive: (state, s) => state.voice?.id === s.take,

  wants(state) {
    const take = state.voice!;
    const phase = take.phase;
    if (phase.kind === "listening" || phase.kind === "ending") return [{ type: "voice.listen", take: take.id, hints: take.hints, context: take.context ?? [], revise: take.to.kind !== "t3po", ...(take.woke && { woke: true as const }) }];
    if (phase.kind === "heard" && phase.sendsIn !== null) return [{ type: "voice.countdown", take: take.id, text: phase.text }];
    return [];
  },

  talksTo: () => null,
};
