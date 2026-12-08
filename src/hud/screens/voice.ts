// Voice: the words while the operator speaks, then the final text with where it goes. Tap sends,
// double tap cancels, hold records over it. The body is one text container from the first word
// to the send, so every change is a text update in place.
import { PROBLEM_TEXT } from "../../voice/problems.ts";
import { notify } from "../notice.ts";
import { backToThread, destinationLabel, nextQuestion, talk } from "../open.ts";
import { BODY, MAX_TEXT_BYTES } from "../page.ts";
import { attention } from "../shell.ts";
import { pop, top, type Destination, type Effect, type Msg, type Screen, type ScreenModule, type State, type Step, type Take, type TakePhase } from "../state.ts";
import { asciiOnly, paginate, wrap } from "../text.ts";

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

const LEAD: Record<TakePhase["kind"], string> = { empty: "", ending: "...  ", failed: "x  ", heard: "", listening: "REC  " };

/** The last lines of what the operator is saying, so the newest words are always in view. */
const tail = (words: string, lines: number) => wrap(asciiOnly(words), BODY.width).slice(-lines).join("\n");

/** The final text, cut to leave room for the line under it. */
const head = (text: string, lines: number) => paginate(asciiOnly(text), BODY.width, lines, MAX_TEXT_BYTES - 80)[0]!;

function body(phase: TakePhase): string {
  switch (phase.kind) {
    case "listening":
      return phase.words ? tail(phase.words, BODY.lines) : "Listening...\n\nTap when done. Double tap cancels.";
    case "ending":
      return tail(phase.words, BODY.lines) || "...";
    case "heard": {
      const ask = phase.sendsIn === null ? "Tap sends. Double tap cancels." : `Sends in ${phase.sendsIn}. Double tap cancels.`;
      return `${head(phase.text, BODY.lines - 2)}\n\n${ask}`;
    }
    case "empty":
      return "Heard nothing, so nothing was sent.\n\nTap to try again. Double tap goes back.";
    case "failed":
      return `${PROBLEM_TEXT[phase.problem]}\nNothing was recorded.`;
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

/** The words go out. An answer moves on to the next question. */
function send(state: State, take: Take, text: string): Step {
  const closed: State = { ...landing(pop(state), take.to), voice: null };
  const say: Effect = { type: "say", to: take.to, text };
  const to = take.to;
  if (to.kind !== "answer") return notify({ state: closed, effects: [say] }, "Sent");
  const answered: State = { ...closed, questions: new Map(closed.questions).set(to.requestId, null) };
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
      // T-3PO can start work with full access, so it always waits for a tap.
      const sendsIn = msg.autoSend && take.to.kind !== "t3po" ? COUNTDOWN_S : null;
      return { state: withPhase(state, take, { kind: "heard", text: msg.text.trim(), sendsIn }), effects: [] };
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
      if (msg.type === "tap" || msg.type === "hold.end") return end(state, take, phase.words);
      if (msg.type === "double" || msg.type === "app.hidden") return close(state, "Cancelled");
      return nothing;
    case "ending":
      return msg.type === "double" || msg.type === "app.hidden" ? close(state, "Cancelled") : nothing;
    case "heard":
      if (msg.type === "tap") return send(state, take, phase.text);
      if (msg.type === "double") return close(state, "Cancelled");
      if (msg.type === "hold.start") return talk(state, take.to);
      // The page may sleep in the background, so a countdown there would send late. It waits for a tap.
      if (msg.type === "app.hidden" && phase.sendsIn !== null) return { state: withPhase(state, take, { ...phase, sendsIn: null }), effects: [] };
      return nothing;
    case "empty":
    case "failed":
      if (msg.type === "tap" || msg.type === "hold.start") return talk(state, take.to);
      if (msg.type === "double") return close(state);
      return nothing;
  }
}

export const voice: ScreenModule<Voice> = {
  view(state) {
    const take = state.voice!;
    const where = `${LEAD[take.phase.kind]}${arrow(state, take.to)} ${destinationLabel(state, take.to)}`;
    return { strip: { text: where }, body: { kind: "text", text: body(take.phase) } };
  },

  update(state, _s, msg) {
    const take = state.voice!;
    return heard(state, take, msg) ?? gesture(state, take, msg);
  },

  alive: (state, s) => state.voice?.id === s.take,

  wants(state) {
    const take = state.voice!;
    const phase = take.phase;
    if (phase.kind === "listening" || phase.kind === "ending") return [{ type: "voice.listen", take: take.id, hints: take.hints }];
    if (phase.kind === "heard" && phase.sendsIn !== null) return [{ type: "voice.countdown", take: take.id }];
    return [];
  },

  talksTo: () => null,
};
