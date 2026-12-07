// A notice: one short word in the strip's aside (`Sent`, `Stopped`, `Send failed`) that says an
// action was taken or failed. The strip is on every page, so it shows wherever the operator lands,
// and only the strip's text changes, which updates in place.
import type { Page } from "./page.ts";
import type { State, Step } from "./state.ts";

export const NOTICE_MS = 3000;

/** Shows `text` in the strip until it expires or the next notice replaces it. */
export function notify(step: Step, text: string): Step {
  const id = step.state.notice.id + 1;
  return {
    state: { ...step.state, notice: { id, text } },
    effects: [...step.effects, { type: "notice.expire", id, ms: NOTICE_MS }],
  };
}

/** Clears the notice when it is still the one that asked to expire. */
export const clearNotice = (state: State, id: number): State =>
  state.notice.id === id ? { ...state, notice: { id, text: "" } } : state;

/** The page with the notice, if any, in place of the strip's aside. */
export function withNotice(state: State, page: Page): Page {
  if (!state.notice.text) return page;
  return { ...page, strip: { text: page.strip?.text ?? "", aside: state.notice.text } };
}
