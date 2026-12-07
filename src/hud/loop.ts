// The loop: update(state, msg) -> { state, effects } and view(state) -> Page. Pure.
import { clearNotice, notify, withNotice } from "./notice.ts";
import type { Page } from "./page.ts";
import { screens } from "./screens/index.ts";
import { applyShellItems } from "./shell.ts";
import { pop, top, type Effect, type Msg, type Screen, type ScreenModule, type State, type Step } from "./state.ts";

const moduleOf = <S extends Screen>(s: S) => screens[s.kind] as unknown as ScreenModule<S>;

export function view(state: State): Page {
  const s = top(state);
  return withNotice(state, moduleOf(s).view(state, s));
}

/**
 * Data slices take the msg first. Screens whose data is gone are popped. Then the top screen
 * takes the msg, or the default applies: double pops, and exits at the root.
 */
export function update(state: State, msg: Msg): Step {
  if (msg.type === "notice") return notify({ state, effects: [] }, msg.text);
  const before = prune(slices(state, msg));
  const s = top(before);
  const step = moduleOf(s).update(before, s, msg) ?? fallback(before, msg);
  return issue(prune(step.state), step.effects);
}

function slices(state: State, msg: Msg): State {
  switch (msg.type) {
    case "notice.clear":
      return clearNotice(state, msg.id);
    case "t3.connection":
      return { ...state, connection: msg.status };
    case "t3.question":
      return { ...state, questions: new Map(state.questions).set(msg.requestId, msg.questions) };
    case "t3.reply":
      return { ...state, replies: new Map(state.replies).set(msg.threadId, { at: msg.at, reply: msg.reply }) };
    case "t3.shell":
      return { ...state, shell: applyShellItems(state.shell, msg.items) };
    default:
      return state;
  }
}

function fallback(state: State, msg: Msg): Step {
  if (msg.type !== "double") return { state, effects: [] };
  return state.nav.length > 1 ? { state: pop(state), effects: [] } : { state, effects: [{ type: "app.exit" }] };
}

function prune(state: State): State {
  let next = state;
  for (let s = top(next); next.nav.length > 1 && moduleOf(s).alive?.(next, s) === false; s = top(next)) next = pop(next);
  return next;
}

/** Adds the top screen's wants that were not wanted after the previous update. */
function issue(state: State, effects: Effect[]): Step {
  const s = top(state);
  const wants = moduleOf(s).wants?.(state, s) ?? [];
  const keys = new Set(wants.map((w) => JSON.stringify(w)));
  const fresh = wants.filter((w) => !state.issued.has(JSON.stringify(w)));
  return { state: { ...state, issued: keys }, effects: [...effects, ...fresh] };
}
