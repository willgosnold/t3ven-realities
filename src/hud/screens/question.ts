// Question: an agent's question on top, its options below. A tap answers; several questions in
// one request go one at a time and are sent together after the last.
import type { Question as Asked } from "../../t3/types.ts";
import { notify } from "../notice.ts";
import { nextQuestion, seeing, talk } from "../open.ts";
import { detailFits, type Item } from "../page.ts";
import { threadName } from "../shell.ts";
import { pop, replace, type Effect, type Screen, type ScreenModule, type State, type Step } from "../state.ts";

type Question = Extract<Screen, { kind: "question" }>;

/** The full question and every option with its description, for `Show all`. */
const fullText = (q: Asked) => [q.question, ...q.options.map((o) => `- ${o.label}${o.description ? `: ${o.description}` : ""}`)].join("\n");

function items(state: State, s: Question, q: Asked): Item[] {
  const { threadId, requestId } = s;
  const step = s.picked.length;
  const options = q.options.map((o) => ({ label: o.label, target: { kind: "answer" as const, threadId, requestId, step, value: o.value } }));
  const say = q.allowCustomAnswer ? [{ label: "Say it", target: { kind: "talk" as const, to: { kind: "answer" as const, threadId, requestId, questionId: q.id } } }] : [];
  const cut = !detailFits(state.profile, q.question, options.length + say.length);
  const more = cut ? [{ label: "Show all", target: { kind: "showAll" as const, requestId } }] : [];
  return [...options, ...more, ...say];
}

/** The last pick sends every answer at once, then triage moves on. */
function answer(state: State, s: Question, questions: readonly Asked[], value: string): Step {
  const picked = [...s.picked, value];
  if (picked.length < questions.length) return { state: replace(state, { ...s, picked }), effects: [] };
  const answers = Object.fromEntries(questions.map((q, i) => [q.id, q.multiSelect ? [picked[i]!] : picked[i]!]));
  const answered = { ...state, questions: new Map(state.questions).set(s.requestId, null) };
  const next = nextQuestion(answered, s.threadId);
  return notify({ ...next, effects: [{ type: "t3.answer", threadId: s.threadId, requestId: s.requestId, answers }, ...next.effects] }, "Sent");
}

/** Double tap leaves the question pending and shows its thread. */
function toThread(state: State, s: Question): Step {
  const below = state.nav[state.nav.length - 2];
  const back = below?.kind === "thread" && below.threadId === s.threadId;
  return { state: back ? pop(state) : replace(state, { kind: "thread", threadId: s.threadId }), effects: [] };
}

export const question: ScreenModule<Question> = {
  view(state, s) {
    const t = state.shell.threads.get(s.threadId)!;
    const questions = state.questions.get(s.requestId);
    const q = questions?.[s.picked.length];
    const count = questions && questions.length > 1 ? ` ${s.picked.length + 1}/${questions.length}` : "";
    const strip = { text: threadName(state.shell, t), aside: `?${count}` };
    if (!q) return { strip, body: { kind: "choice", detail: "Loading...", items: [] } };
    if (s.full) return { strip, body: { kind: "text", text: fullText(q) } };
    return { strip, body: { kind: "choice", detail: q.question, items: items(state, s, q) } };
  },

  update(state, s, msg) {
    if (s.full) {
      if (msg.type === "tap" || msg.type === "double") return { state: replace(state, { ...s, full: false }), effects: [] };
      return;
    }
    if (msg.type === "double") return toThread(state, s);
    if (msg.type !== "tap") return;
    const target = msg.target;
    const questions = state.questions.get(s.requestId);
    if (target?.kind === "talk") return talk(state, target.to);
    if (target?.kind === "showAll" && target.requestId === s.requestId) return { state: replace(state, { ...s, full: true }), effects: [] };
    if (target?.kind !== "answer" || !questions) return;
    if (target.threadId !== s.threadId || target.requestId !== s.requestId || target.step !== s.picked.length) return;
    return answer(state, s, questions, target.value);
  },

  alive(state, s) {
    const t = state.shell.threads.get(s.threadId);
    return t?.pendingRuntimeRequest?.id === s.requestId && state.questions.get(s.requestId) !== null;
  },

  talksTo(state, s) {
    const q = state.questions.get(s.requestId)?.[s.picked.length];
    const { threadId, requestId } = s;
    return q?.allowCustomAnswer ? { kind: "answer", threadId, requestId, questionId: q.id } : { kind: "thread", threadId };
  },

  wants(state, s) {
    const fetch: Effect[] = state.questions.has(s.requestId) || state.connection !== "live" ? [] : [{ type: "t3.fetchQuestion", threadId: s.threadId, requestId: s.requestId }];
    return [...fetch, ...seeing(state.shell.threads.get(s.threadId)!)];
  },
};
