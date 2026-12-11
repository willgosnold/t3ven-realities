// The loop: update(state, msg) -> { state, effects } and view(state) -> Page. Pure.
import { clearNotice, notify, withNotice } from "./notice.ts";
import { confirm, talk } from "./open.ts";
import { addressOf } from "../voice/address.ts";
import { listOrder, sends, startRow, type Item, type Page } from "./page.ts";
import { rest, restView, restWants } from "./rest.ts";
import { screens } from "./screens/index.ts";
import { trackRunStarts } from "./screens/thread.ts";
import { menusOf, PROBE_HARDWARE, withHardware, type Profile } from "../surface/profile.ts";
import { startCheck } from "./screens/check.ts";
import { MIC_DOT } from "./text.ts";
import { applyShellItems, emptyShell, mergeMachines, moves, stoppedAt, waits, type Machines } from "./shell.ts";
import { HOME_MACHINE, type ThreadId } from "../t3/types.ts";
import { withPage } from "../t3/conversation.ts";
import { effectKey, INPUT_MSGS, pop, push, top, type Destination, type Effect, type Msg, type Nav, type Screen, type ScreenModule, type State, type Step } from "./state.ts";

const moduleOf = <S extends Screen>(s: S) => screens[s.kind] as unknown as ScreenModule<S>;

/**
 * The profile pages are laid out and gestures filtered by: the phone's answers, except under the
 * first-day check, which must see every gesture and glyph the device can deliver to find out.
 */
export const activeProfile = (state: State): Profile =>
  state.rest.kind === "awake" && top(state).kind === "check" ? withHardware(state.profile, PROBE_HARDWARE) : state.profile;

export function view(state: State): Page {
  if (state.rest.kind !== "awake") return marked(state, restView(state));
  const s = top(state);
  const page = moduleOf(s).view(state, s);
  const b = page.body;
  if (b.kind !== "menu") return marked(state, withNotice(state, page));
  const body = menusOf(activeProfile(state)) === "list" ? { ...b, items: listOrder(b.items) } : { ...b, cursor: state.cursor };
  return marked(state, withNotice(state, { ...page, body }));
}

/**
 * Whether the page after `msg` paints at once rather than on the data pace: input does, and so
 * does a change of rest, so a peek shows its full five seconds from the stop that raised it.
 */
export const paintsAtOnce = (prev: State, next: State, msg: Msg): boolean => INPUT_MSGS.has(msg.type) || prev.rest.id !== next.rest.id;

/**
 * Data slices take the msg first. Screens whose data is gone are popped. Rest takes it next, and
 * keeps the gestures that only wake the glasses. A scroll on a menu moves its cursor. Then the top
 * screen takes the msg, or the default applies: double pops, and exits at the root.
 */
export function update(state: State, msg: Msg): Step {
  if (msg.type === "notice") return notify({ state, effects: [] }, msg.text);
  if (msg.type === "voice.woke") return woke(state);
  if (msg.type === "t3po.undone") return notify({ state: slices(state, msg), effects: [] }, msg.titles.length ? "Undone" : "Nothing to undo");
  const rested = rest(state, prune(slices(state, msg)), msg);
  if (rested.done) return issue(follow(state, prune(rested.state)), rested.effects);
  const before = rested.state;
  const rows = msg.type === "scroll" ? menu(before) : null;
  if (msg.type === "scroll" && rows) {
    const cursor = Math.max(0, Math.min(rows.length - 1, before.cursor + (msg.edge === "bottom" ? 1 : -1)));
    return issue({ ...before, cursor }, []);
  }
  const s = top(before);
  const step = msg.type === "typed" ? typed(before, msg.text) : (moduleOf(s).update(before, s, msg) ?? fallback(before, msg));
  return issue(follow(state, prune(step.state)), step.effects);
}

/**
 * While the display is awake, a peek included, and no take has the mic, the ear listens for a
 * wake phrase: where the phone's setting is on and the mic can stay open. Never on the pair
 * screen or under the first-day check, which holds the mic itself.
 */
export function earWants(state: State): Effect[] {
  if (!state.listenForName || !state.profile.hardware.openMic || state.rest.kind === "resting" || state.voice) return [];
  const s = top(state).kind;
  return s === "voice" || s === "pair" || s === "check" ? [] : [{ type: "voice.wake", phrases: state.wake }];
}

/** The ear heard the name: a take for T-3PO, on whatever screen, the glasses awake for it. */
function woke(state: State): Step {
  if (!earWants(state).length) return { state, effects: [] };
  const awake: State = state.rest.kind === "awake" ? state : { ...state, rest: { kind: "awake", id: state.rest.id + 1 } };
  const step = talk(awake, { kind: "t3po" }, { type: "voice.woke" });
  return issue(follow(state, prune(step.state)), step.effects);
}

/**
 * The strip's mark while the mic is open for the name, at the end of the aside: the dot a phone
 * shows for a mic in use. The G2 font has no microphone (`MIC_DOT` in text.ts), and a dot the font
 * skipped would hide an open mic, so it is the word until the glyphs answer says the font draws it.
 */
export const micMark = (glyphs: boolean): string => (glyphs ? MIC_DOT : "mic");
function marked(state: State, page: Page): Page {
  if (!earWants(state).length || !page.strip) return page;
  const mark = micMark(state.profile.hardware.glyphs);
  const aside = page.strip.aside ? `${page.strip.aside}  ${mark}` : mark;
  return { ...page, strip: { ...page.strip, aside } };
}

/** The rows of the top screen's menu, or null when it shows none. Rest does not hide them. */
function menu(state: State): Item[] | null {
  const s = top(state);
  const body = moduleOf(s).view(state, s).body;
  return body.kind === "menu" ? body.items : null;
}

const rowKey = (item: Item) => JSON.stringify(item.target ?? item.label);

/**
 * Where the cursor goes when the rows change under it, so it never lands on a row that sends
 * unless the operator moved it there. It stays on the row it was on. When that row left, it takes
 * the row's place, unless the row there sends. A new top screen, or one come back to, starts on
 * its start row (`startRow`), which a firmware list shows first.
 */
function follow(prev: State, next: State): State {
  const rows = menu(next);
  const cursor = rows ? landing(rows, top(prev) === top(next) ? menu(prev)?.[next.cursor] : undefined, next.cursor) : 0;
  return cursor === next.cursor ? next : { ...next, cursor };
}

function landing(rows: Item[], was: Item | undefined, place: number): number {
  if (!was) return startRow(rows);
  const found = rows.findIndex((r) => rowKey(r) === rowKey(was));
  if (found >= 0) return found;
  const there = Math.min(place, rows.length - 1);
  return there >= 0 && !sends(rows[there]!) ? there : startRow(rows);
}

function slices(state: State, msg: Msg): State {
  switch (msg.type) {
    case "away.undo": {
      const away = new Set(state.away);
      away.delete(msg.threadId);
      return { ...state, away };
    }
    case "check.start":
      return top(state).kind === "check" ? state : push(state, startCheck());
    case "clock":
      return { ...state, now: msg.now };
    case "digest":
      return { ...state, digests: new Map(state.digests).set(msg.digest.threadId, msg.digest) };
    case "hardware":
      return { ...state, profile: withHardware(state.profile, msg.hardware) };
    case "nav.restore":
      return restore(state, msg.screens);
    case "notice.clear":
      return clearNotice(state, msg.id);
    case "phrases":
      return { ...state, phrases: msg.phrases };
    case "wake":
      return { ...state, wake: msg.phrases };
    case "listen.name":
      return { ...state, listenForName: msg.on };
    case "t3.connection":
      return { ...state, connection: msg.status };
    case "t3.question": {
      // A question read again, after an answer that failed, can be answered again.
      const answered = new Set(state.answered);
      answered.delete(msg.requestId);
      return { ...state, answered, questions: new Map(state.questions).set(msg.requestId, msg.questions) };
    }
    case "t3.read": {
      const pending = msg.feed.pending;
      return {
        ...state,
        feeds: new Map(state.feeds).set(msg.threadId, msg.feed),
        reads: new Map(state.reads).set(msg.threadId, msg.stop),
        questions: pending?.kind === "question" ? new Map(state.questions).set(pending.id, pending.questions) : state.questions,
      };
    }
    case "machine.gone": {
      if (!state.machines.has(msg.id)) return state;
      const machines = new Map(state.machines);
      machines.delete(msg.id);
      return withMachines(state, machines);
    }
    case "t3.shell": {
      const machine = msg.machine ?? state.machines.get(HOME_MACHINE)?.machine ?? { id: HOME_MACHINE, label: "" };
      const own = applyShellItems(state.machines.get(machine.id)?.shell ?? emptyShell(), msg.items);
      return withMachines(state, new Map(state.machines).set(machine.id, { machine, shell: own }));
    }
    case "t3.history": {
      const feed = state.feeds.get(msg.threadId);
      if (!feed || !reading(state, msg.threadId)) return state;
      const earlier = withPage(state.histories.get(msg.threadId), feed, msg.cursor, msg.page);
      return earlier ? { ...state, histories: new Map(state.histories).set(msg.threadId, earlier) } : state;
    }
    case "t3.suggestion":
      return { ...state, suggestions: new Map(state.suggestions).set(msg.threadId, msg.suggestion) };
    case "t3.thread":
      return { ...state, feeds: new Map(state.feeds).set(msg.feed.threadId, msg.feed) };
    case "t3po.undone": {
      const t = state.shell.threads.get(msg.threadId);
      return t && msg.titles.length ? { ...state, undone: new Map(state.undone).set(t.id, { stop: stoppedAt(t), titles: msg.titles }) } : state;
    }
    default:
      return state;
  }
}

/** The machines' shells, and the merged shell the screens read. A screen on a thread T3 moved follows it to its new id. */
function withMachines(state: State, machines: Machines): State {
  const shell = mergeMachines(machines);
  // A card put away here stays away until T3 agrees it no longer waits.
  const away = new Set([...state.away].filter((id) => { const t = shell.threads.get(id); return t && waits(t, state.now); }));
  const moved = moves(shell);
  const followed = moved.size ? state.nav.map((s) => follows(s, moved)) : state.nav;
  // The stack stays the same object unless a screen is on a moved thread.
  const nav = followed.every((s, i) => s === state.nav[i]) ? state.nav : (followed as unknown as Nav);
  return { ...state, machines, away, shell, nav, runStarts: trackRunStarts(state.shell, shell, state.runStarts) };
}

/** The screen with the thread it is on replaced by the one T3 moved it to. */
function follows(s: Screen, moved: ReadonlyMap<ThreadId, ThreadId>): Screen {
  if (s.kind === "home") return s.at?.threadId && moved.has(s.at.threadId) ? { ...s, at: { ...s.at, threadId: moved.get(s.at.threadId)! } } : s;
  return "threadId" in s && moved.has(s.threadId) ? ({ ...s, threadId: moved.get(s.threadId)! } as Screen) : s;
}

/** Pushes saved screens back over the root, up to the first one whose data is gone. */
function restore(state: State, screens: readonly Screen[]): State {
  let next = state;
  for (const s of screens) {
    const pushed = push(next, s);
    if (moduleOf(s).alive?.(pushed, s) === false) break;
    next = pushed;
  }
  return next;
}

/** Where words from the top screen go: the take's own place on the voice screen, else where the screen says, T-3PO unless it says otherwise. */
function destination(state: State): Destination | null {
  const s = top(state);
  if (s.kind === "voice") return state.voice?.to ?? null;
  return moduleOf(s).talksTo ? moduleOf(s).talksTo!(state, s) : { kind: "t3po" };
}

/**
 * Typed words wait on the confirm page, bound where a hold would send them unless they start with
 * an address. A bare address opens a take for T-3PO. Typed over a take, they replace it.
 */
function typed(state: State, text: string): Step {
  const to = destination(state);
  if (!to || !text.trim()) return { state, effects: [] };
  const below = top(state).kind === "voice" ? { ...pop(state), voice: null } : state;
  const addressed = addressOf(text, state.wake);
  if (addressed.to === "t3po" && !addressed.text) return talk(below, { kind: "t3po" });
  return confirm(below, to, text.trim());
}

/** Hold talks to where the screen says, T-3PO unless it says otherwise. Double pops, and exits at the root. */
function fallback(state: State, msg: Msg): Step {
  if (msg.type === "hold.start") {
    const to = destination(state);
    return to ? talk(state, to, msg) : { state, effects: [] };
  }
  if (msg.type !== "double") return { state, effects: [] };
  return state.nav.length > 1 ? { state: pop(state), effects: [] } : { state, effects: [{ type: "app.exit" }] };
}

const reading = (state: State, threadId: ThreadId) => state.nav.some((s) => s.kind === "thread" && s.threadId === threadId);

/**
 * Pops dead screens off the top. A take lives only while its screen is on top, so a buried one
 * never records again. A thread's older pages live only while its Thread screen is on the stack.
 */
function prune(state: State): State {
  let next = state;
  for (let s = top(next); next.nav.length > 1 && moduleOf(s).alive?.(next, s) === false; s = top(next)) next = pop(next);
  if (next.voice && top(next).kind !== "voice") next = { ...next, voice: null };
  const kept = [...next.histories].filter(([id]) => reading(next, id));
  return kept.length === next.histories.size ? next : { ...next, histories: new Map(kept) };
}

/**
 * Cancels what stopped being wanted since the previous update, and issues what is newly wanted:
 * the top screen's wants while the glasses are lit, and rest's timer. A screen at rest is not on
 * the glasses, so it wants nothing: no clock, no feed, and no visit that would mark a thread seen.
 */
function issue(state: State, effects: Effect[]): Step {
  const s = top(state);
  const screen = state.rest.kind === "awake" ? (moduleOf(s).wants?.(state, s) ?? []) : [];
  const wants = new Map([...screen, ...restWants(state), ...earWants(state)].map((w) => [effectKey(w), w]));
  const gone = [...state.issued].filter(([key]) => !wants.has(key)).map(([, effect]): Effect => ({ type: "cancel", effect }));
  const fresh = [...wants].filter(([key]) => !state.issued.has(key)).map(([, w]) => w);
  return { state: { ...state, issued: wants }, effects: [...effects, ...gone, ...fresh] };
}
