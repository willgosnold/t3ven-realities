// Rest: the glasses go dark when the operator leaves them alone, peek for a few seconds when a
// thread stops, and wake the moment they are touched. Rest is not a screen. The stack under it
// stays as it was, so the operator wakes to exactly where they were. The rest page has the same
// containers as a text screen with a strip, so resting and waking there are text updates in place.
import { HOME_MACHINE, type ThreadId, type ThreadShell } from "../t3/types.ts";
import { talk, talkTo } from "./open.ts";
import type { Page } from "./page.ts";
import { attention, deck, isWorking, machineTag, stoppedAt, threadName } from "./shell.ts";
import { top, type Effect, type Msg, type Rest, type RestSettings, type Screen, type State, type Step } from "./state.ts";

/** Every rest timing. The phone picks `afterMs` from `choices`; the rest are guesses to tune on glasses. */
export const REST = {
  /** The phone's "Rest after" choices. Null: never. */
  choices: [10_000, 30_000, 60_000, 300_000, null] as readonly (number | null)[],
  defaults: { afterMs: 30_000, count: true } as RestSettings,
  /** How long a peek shows before the glasses rest again. */
  peekMs: 5_000,
  /** A working thread's ticker the operator opened rests this many times later than other screens. */
  tickerFactor: 4,
};

/** Screens that never rest: the first-day check waits on the operator, the voice screen records or waits for a confirm, and pairing shows a code to read. */
const NEVER_RESTS: ReadonlySet<Screen["kind"]> = new Set(["check", "pair", "voice"]);

/** The gestures. Each one restarts the wait, and while the glasses rest each one wakes them. */
const INPUT: ReadonlySet<Msg["type"]> = new Set(["double", "hold.end", "hold.start", "scroll", "tap"]);

/** How long the screen on top stays lit with no input, or null when it never rests. */
function restAfter(state: State): number | null {
  const after = state.restSettings.afterMs;
  const s = top(state);
  if (after === null || NEVER_RESTS.has(s.kind)) return null;
  const t = s.kind === "thread" ? state.shell.threads.get(s.threadId) : undefined;
  return t && isWorking(t) ? after * REST.tickerFactor : after;
}

/** The one timer rest needs: the wait while awake, the peek's few seconds, nothing while resting. */
export function restWants(state: State): Effect[] {
  const r = state.rest;
  const ms = r.kind === "peek" ? REST.peekMs : r.kind === "awake" ? restAfter(state) : null;
  return ms === null ? [] : [{ type: "rest.timer", id: r.id, ms }];
}

const to = (state: State, kind: "awake" | "resting"): State => ({ ...state, rest: { kind, id: state.rest.id + 1 } });

/** Cards in the deck now that were not, or stopped again since: a finish, a failure, a question. */
function stops(prev: State, state: State): ThreadId[] {
  const key = (t: ThreadShell) => `${t.id} ${stoppedAt(t)}`;
  const was = new Set(deck(prev).map(key));
  return deck(state).filter((t) => !was.has(key(t))).map((t) => t.id);
}

/** The peeked threads still in the deck, most urgent first. */
const peeked = (state: State, r: Extract<Rest, { kind: "peek" }>) => deck(state).filter((t) => r.threadIds.includes(t.id));

/** Now, on the card of the first thread the peek showed. */
function openPeek(state: State, r: Extract<Rest, { kind: "peek" }>): State {
  const cards = deck(state);
  const index = cards.findIndex((t) => r.threadIds.includes(t.id));
  return index < 0 ? state : { ...state, nav: [{ kind: "home", at: { threadId: cards[index]!.id, index } }] };
}

/**
 * Rest takes each msg after the data slices and before the top screen. `done`: the msg ends here,
 * because it only woke the glasses or was rest's own. Otherwise the top screen takes it on `state`.
 */
export function rest(prev: State, state: State, msg: Msg): Step & { done: boolean } {
  const r = state.rest;
  const pass = (next: State) => ({ state: next, effects: [], done: false });
  const done = (next: State, effects: Effect[] = []) => ({ state: next, effects, done: true });
  if (msg.type === "rest.due") return done(msg.id === r.id && r.kind !== "resting" ? to(state, "resting") : state);
  if (msg.type === "rest.settings") return done(to({ ...state, restSettings: msg.settings }, "awake"));
  if (msg.type === "t3.shell") {
    // A machine's first shell, at start or back from sleep, brings cards that stopped while away from here: no peek.
    const first = !prev.machines.has(msg.machine?.id ?? HOME_MACHINE);
    const fresh = r.kind === "awake" || prev.shell.sequence < 0 || first ? [] : stops(prev, state);
    if (!fresh.length) return pass(state);
    const threadIds = [...(r.kind === "peek" ? r.threadIds.filter((id) => !fresh.includes(id)) : []), ...fresh];
    return pass({ ...state, rest: { kind: "peek", id: r.id + 1, threadIds } });
  }
  if (msg.type !== "typed" && msg.type !== "check.start" && !INPUT.has(msg.type)) return pass(state);
  const awake = to(state, "awake");
  // Typed words wake the glasses and go where they would have gone awake.
  if (msg.type === "typed") return pass(r.kind === "awake" && restAfter(state) === null ? state : awake);
  // Input restarts the wait, when there is one.
  if (r.kind === "awake") return pass(restAfter(state) === null ? state : awake);
  if (r.kind === "resting") return msg.type === "hold.start" ? pass(awake) : done(awake);
  // A peek: tap opens the card it shows, hold talks to it, double lets the glasses rest again.
  if (msg.type === "double") return done(to(state, "resting"));
  if (msg.type === "tap") return done(openPeek(awake, r));
  if (msg.type !== "hold.start") return done(awake);
  const only = peeked(state, r);
  if (only.length !== 1) return pass(awake);
  const { state: talking, effects } = talk(openPeek(awake, r), talkTo(state, only[0]!.id), msg);
  return done(talking, effects);
}

/** Dark, or one line on the strip: the peek, else how many cards wait when the operator wants the count. */
export function restView(state: State): Page {
  const r = state.rest;
  const shown = r.kind === "peek" ? peeked(state, r) : [];
  const cards = deck(state);
  const one = shown.length === 1 ? shown[0]! : null;
  const line = one
    ? [attention(one).glyph.trim(), threadName(state.shell, one)].filter(Boolean).join(" ")
    : shown.length
      ? `${shown.length} new`
      : state.restSettings.count && cards.length
        ? `${cards.length} waiting`
        : "";
  return { strip: { text: line, ...(one && machineTag(one) ? { aside: machineTag(one) } : {}) }, body: { kind: "text", text: "" } };
}
