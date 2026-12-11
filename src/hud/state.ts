// The kernel's data: one State, the Msgs that change it, the Effects it asks for. Keep each
// union in alphabetical order so parallel features add lines in different places.
import type {
  ApprovalDecision,
  ConnectionStatus,
  HistoryPage,
  Machine,
  MachineId,
  Question,
  RuntimeRequestId,
  ShellItem,
  Suggestion,
  ThreadFeed,
  ThreadId,
  ThreadShell,
} from "../t3/types.ts";
import { HOME_MACHINE } from "../t3/types.ts";
import { G2, type Hardware, type Profile } from "../surface/profile.ts";
import type { Painted, SurfaceKind } from "../surface/surface.ts";
import type { Digest } from "../digest/digest.ts";
import type { CheckStep, Findings, Heard } from "./check.ts";
import type { Unpaired } from "../phone/state.ts";
import type { VoiceProblem } from "../voice/problems.ts";
import type { Page } from "./page.ts";
import type { Spot } from "./reader.ts";
import type { Earlier } from "../t3/conversation.ts";
import { NO_PHRASES, type Phrases } from "./phrases.ts";
import { emptyShell, type Machines, type Shell } from "./shell.ts";
import { WAKE_DEFAULTS } from "../voice/address.ts";

/** One member per screen. The registry in ./screens/index.ts maps each `kind` to its module. */
export type Screen =
  | { kind: "actions"; threadId: ThreadId }
  | { kind: "approve"; threadId: ThreadId; requestId: RuntimeRequestId }
  /** The menu of the base card on Now: talk to T-3PO, or see who is working. */
  | { kind: "base" }
  /** The menu of a card on Now. */
  | { kind: "card"; threadId: ThreadId }
  /**
   * The first-day check. `samples`: the step's timings in ms so far. `heard`: the swipe step's
   * gestures, as they arrived. See ./check.ts.
   */
  | { kind: "check"; step: CheckStep; found: Findings; samples: readonly number[]; heard: readonly Heard[] }
  /**
   * Now: one card of the deck. `at` is the card on screen, null for the base card after the last,
   * and the position it had when last shown, which a card that leaves hands to the one after it.
   * Absent: the first card.
   */
  | { kind: "home"; at?: { threadId: ThreadId | null; index: number } }
  /** The whole screen while the app has no T3 session, saying why and where to pair. */
  | { kind: "pair"; why: Unpaired }
  | { kind: "question"; threadId: ThreadId; requestId: RuntimeRequestId; picked: readonly string[]; full: boolean }
  | { kind: "quick"; threadId: ThreadId }
  | { kind: "snooze"; threadId: ThreadId }
  /** `spot`: where the reader stands in the conversation (./reader.ts). Absent: the latest, on its first page. */
  | { kind: "thread"; threadId: ThreadId; spot?: Spot }
  /** Listening, then the words heard. `take` is `State.voice.id`; the utterance itself lives in `State.voice`. */
  | { kind: "voice"; take: number }
  | { kind: "working" };

/** What a list row stands for. A tap carries the target of the row that was on the glasses. */
export type Target =
  | { kind: "action"; threadId: ThreadId; action: "interrupt" | "quick" | "settle" }
  | { kind: "answer"; threadId: ThreadId; requestId: RuntimeRequestId; step: number; value: string }
  | { kind: "card"; threadId: ThreadId; action: "open" | "settle" | "snooze" | "undo" }
  /** Move the thread to another machine in the deck. */
  | { kind: "move"; threadId: ThreadId; to: Machine }
  /** The operator's answer to a first-day check step that asks what they see. */
  | { kind: "check"; step: CheckStep; answer: boolean }
  | { kind: "decide"; threadId: ThreadId; requestId: RuntimeRequestId; decision: ApprovalDecision }
  /** Back to the newest of the thread: its newest reply, or its ticker while it works. */
  | { kind: "latest"; threadId: ThreadId }
  | { kind: "quick"; threadId: ThreadId; text: string }
  | { kind: "showAll"; requestId: RuntimeRequestId }
  | { kind: "snooze"; threadId: ThreadId; until: SnoozeFor }
  | { kind: "talk"; to: Destination }
  | { kind: "thread"; threadId: ThreadId }
  | { kind: "working" };

/** The snooze choices, resolved to a time when tapped. */
export type SnoozeFor = "1h" | "3h" | "tomorrow";

/** Where words from the glasses go: a free-text answer to a question, T-3PO, or a message to a thread. */
export type Destination =
  | { kind: "answer"; threadId: ThreadId; requestId: RuntimeRequestId; questionId: string }
  | { kind: "t3po" }
  | { kind: "thread"; threadId: ThreadId };

/**
 * One utterance, from the first frame to its fate. `id` grows with every take, so a transcript
 * that arrives late for an earlier take is dropped.
 */
export interface Take {
  id: number;
  to: Destination;
  /** Names the ear should spell right, taken once when the take starts. */
  hints: readonly string[];
  /** The destination thread's last lines, which help the ear correct the final. Absent: none. */
  context?: readonly string[];
  /** A hold started it, so its release, whenever one arrives, ends it. */
  held?: boolean;
  /** The ear heard the name with the display awake: the take carries on the speech it already has. */
  woke?: true;
  /** A row offered the words, too long to show whole there. They teach no phrase. */
  offered?: true;
  phase: TakePhase;
}

export type TakePhase =
  /** The mic is open. `words` is the ear's best guess so far. */
  | { kind: "listening"; words: string }
  /** The operator stopped; the mic is closed and the final text is on its way. */
  | { kind: "ending"; words: string }
  /** The final text, waiting for a tap. `sendsIn` counts down the seconds to sending it unasked. */
  | { kind: "heard"; text: string; sendsIn: number | null }
  /** The ear heard nothing worth sending. */
  | { kind: "empty" }
  | { kind: "failed"; problem: VoiceProblem };

/** Which input surface a gesture came from, when the event says. */
export type Source = "left" | "right" | "ring";

export type Msg =
  /** The page or the glasses app went to the background. Recording stops. */
  | { type: "app.hidden" }
  /** A settle or snooze sent from here failed, so the card comes back. */
  | { type: "away.undo"; threadId: ThreadId }
  /** The first-day check's timer for `step` ran out. */
  | { type: "check.due"; step: CheckStep }
  /** How many mic frames the first-day check's mic step has heard so far. */
  | { type: "check.heard"; frames: number }
  /** The phone asked for the first-day check. */
  | { type: "check.start" }
  | { type: "clock"; now: number }
  /** A digest of a thread's latest turn, from the digest service. See `digestLines`. */
  | { type: "digest"; digest: Digest }
  | { type: "double"; source?: Source }
  /** The phone's hardware answers, at launch and on every change. */
  | { type: "hardware"; hardware: Hardware }
  | { type: "hold.end"; source?: Source }
  | { type: "hold.start"; source?: Source }
  /** A linked machine went to sleep or was unlinked: its cards leave the deck until its shell comes back. */
  | { type: "machine.gone"; id: MachineId }
  | { type: "nav.restore"; screens: Screen[] }
  | { type: "notice"; text: string }
  | { type: "notice.clear"; id: number }
  /** A page landed on the surface, and how long it took. Sent only while the first-day check is on top. */
  | ({ type: "painted" } & Painted)
  /** What the phone keeps of the operator's own phrases, on load and on every change. */
  | { type: "phrases"; phrases: Phrases }
  /** The operator's wake phrases, from the gateway, at launch and on every change. */
  | { type: "wake"; phrases: readonly string[] }
  /** The phone's "Listen for T-3PO while the display is awake", at launch and on every change. */
  | { type: "listen.name"; on: boolean }
  /** The ear heard a wake phrase at the start of some speech, and that speech is now a take. */
  | { type: "voice.woke" }
  /** The rest timer `id` ran out. */
  | { type: "rest.due"; id: number }
  /** The phone's rest settings, at launch and on every change. */
  | { type: "rest.settings"; settings: RestSettings }
  /** `at`, on a scroll or a tap: when it arrived, in ms. Set only under the first-day check, which counts them raw. */
  | { type: "scroll"; edge: "top" | "bottom"; source?: Source; at?: number }
  | { type: "t3.connection"; status: ConnectionStatus }
  /** The questions of a request, read when its card opened. Null: the request is no longer pending. */
  | { type: "t3.question"; requestId: RuntimeRequestId; questions: Question[] | null }
  /** One bounded read of a card's thread, made for the stop `stop` (see `stoppedAt`). */
  | { type: "t3.read"; threadId: ThreadId; stop: string; feed: ThreadFeed }
  /** The history read of `cursor` for the thread's reader: one older page, or null when the read failed. */
  | { type: "t3.history"; threadId: ThreadId; cursor: string; page: HistoryPage | null }
  /** Shell items from one machine's server. Absent `machine`: the home machine. */
  | { type: "t3.shell"; items: ShellItem[]; machine?: Machine }
  /** A thread's prompt suggestion, now and on every change while wanted. */
  | { type: "t3.suggestion"; threadId: ThreadId; suggestion: Suggestion | null }
  | { type: "t3.thread"; feed: ThreadFeed }
  /** T-3PO's Undo finished: the titles of the threads it stopped and archived, none when there was nothing to undo. */
  | { type: "t3po.undone"; threadId: ThreadId; titles: string[] }
  | { type: "tap"; target: Target | null; source?: Source; at?: number }
  /** Words the operator typed. They land on the voice screen's confirm page, bound where a hold would send them. */
  | { type: "typed"; text: string }
  /** The final text. `autoSend`: the operator asked on the phone to send without a tap. */
  | { type: "voice.final"; take: number; text: string; autoSend: boolean }
  | { type: "voice.failed"; take: number; problem: VoiceProblem }
  | { type: "voice.partial"; take: number; text: string }
  /** The final, corrected by the ear a moment later. It replaces the text on screen. */
  | { type: "voice.revised"; take: number; text: string }
  /** A second of the countdown to sending passed. */
  | { type: "voice.tick"; take: number };

/**
 * Msgs that paint at once. The final text answers the operator's release, and a notice or Undo's
 * end says how their action landed (`Steered`, `Undone`), so they paint at once too rather than on
 * the data paint window.
 */
export const INPUT_MSGS: ReadonlySet<Msg["type"]> = new Set(["check.start", "double", "hold.end", "hold.start", "notice", "scroll", "t3po.undone", "tap", "typed", "voice.final", "voice.revised", "voice.woke"]);

/** Plain data. A driver in src/app/drivers.ts runs each type. */
export type Effect =
  | { type: "app.exit" }
  /** From the kernel: a want that is no longer wanted. Its driver's stop runs, if it left one. */
  | { type: "cancel"; effect: Effect }
  /** A `check.due` msg after `ms`, unless cancelled first. */
  | { type: "check.timer"; step: CheckStep; ms: number }
  /** Holds the mic open for `ms`, sending `check.heard` with the frames counted, then `check.due` for the mic step. */
  | { type: "check.mic"; ms: number }
  /** A `clock` msg now and then while wanted. */
  | { type: "clock" }
  /** A `digest` msg with the thread's digest now, if the service has one, and with each new one while wanted. */
  /** The digest service's digests of a thread on `machine`, which keys them with the thread. */
  | { type: "digest.watch"; threadId: ThreadId; machine: MachineId }
  /** The first-day check finished: the phone sets the switches and keeps the table. */
  | { type: "hardware.save"; found: Findings }
  | { type: "notice.expire"; id: number; ms: number }
  /** A `rest.due` msg after `ms`, unless cancelled first. */
  | { type: "rest.timer"; id: number; ms: number }
  /** Words to a destination, sent as said. The driver reports the delivery in the strip. `offered`: a row offered the words, so they are not the operator's own and teach no phrase. */
  | { type: "say"; to: Destination; text: string; offered?: true }
  | { type: "t3.answer"; threadId: ThreadId; requestId: RuntimeRequestId; answers: Record<string, string | string[]> }
  | { type: "t3.fetchQuestion"; threadId: ThreadId; requestId: RuntimeRequestId }
  /** A `t3.history` msg with the page of the thread's conversation before `cursor`, read on the thread's own machine. */
  | { type: "t3.history"; threadId: ThreadId; cursor: string }
  | { type: "t3.interrupt"; threadId: ThreadId }
  /** A `t3.read` msg with one bounded read of the thread. */
  | { type: "t3.read"; threadId: ThreadId; stop: string }
  | { type: "t3.respond"; threadId: ThreadId; requestId: RuntimeRequestId; decision: ApprovalDecision }
  | { type: "t3.settle"; threadId: ThreadId }
  | { type: "t3.snooze"; threadId: ThreadId; until: string }
  /** A `t3.suggestion` msg with the thread's prompt suggestion on every change while wanted. */
  | { type: "t3.subscribeSuggestion"; threadId: ThreadId }
  /** A `t3.thread` msg with the thread's feed on every change while wanted. */
  | { type: "t3.subscribeThread"; threadId: ThreadId }
  | { type: "t3.visit"; threadId: ThreadId; at: string }
  /** Move the thread to another machine, as T3 Code's Move does. The driver says how it went in the strip. */
  | { type: "t3.move"; threadId: ThreadId; to: Machine }
  /** Stop and archive what T-3PO's latest run launched, each proven by T3's data. */
  | { type: "t3po.undo"; threadId: ThreadId }
  /** A `voice.tick` msg each second while wanted. `text`: the words it counts down to, so new words start a new countdown. */
  | { type: "voice.countdown"; take: number; text: string }
  /** Stop the take's mic and ask the ear for its final text. */
  | { type: "voice.end"; take: number }
  /** While wanted, the mic is open and its frames go to the ear. Cancelled, the mic closes and the take is dropped. */
  /** `revise`: ask the ear to correct the final, for words to a thread. */
  | { type: "voice.listen"; take: number; hints: readonly string[]; context: readonly string[]; revise: boolean; woke?: true }
  /** The mic open while the display is awake, the ear listening for a wake phrase. `voice.woke` when it hears one. */
  | { type: "voice.wake"; phrases: readonly string[] };

/** Two effects with the same key are the same want. */
export const effectKey = (e: Effect): string => JSON.stringify(e);

/** What a screen that shows a thread's outcome wants while on top. */
export const wantDigest = (t: ThreadShell): Effect => ({ type: "digest.watch", threadId: t.id, machine: t.machine?.id ?? HOME_MACHINE });

export type Nav = readonly [Screen, ...Screen[]];

/**
 * Whether the glasses are lit. Rest is not a screen: the stack under it stays as it was. `id`
 * grows with every input and every change here, so the timer of an older one is never obeyed.
 * See ./rest.ts.
 */
export type Rest =
  | { kind: "awake"; id: number }
  /** One line for a few seconds: the threads that stopped while the glasses rested, in the order they stopped. */
  | { kind: "peek"; id: number; threadIds: readonly ThreadId[] }
  | { kind: "resting"; id: number };

/** The phone's rest settings. `afterMs` null: never rest. `count`: show how many cards wait while resting. */
export interface RestSettings {
  afterMs: number | null;
  count: boolean;
}

export interface State {
  /** Cards the operator settled or snoozed here, until the shell says so or the command fails. */
  away: ReadonlySet<ThreadId>;
  connection: ConnectionStatus;
  /**
   * The row under a text menu's cursor on the top screen. A new top screen starts on its first
   * row. Scroll moves it, and it stays on its row when rows come and go. See `menu` in ./loop.ts.
   */
  cursor: number;
  /** The latest digest of each thread a screen wanted one for. */
  digests: ReadonlyMap<ThreadId, Digest>;
  /** The latest feed of each thread a screen subscribed to. */
  feeds: ReadonlyMap<ThreadId, ThreadFeed>;
  /** The older pages each open Thread screen read, dropped when its screen leaves the stack. */
  histories: ReadonlyMap<ThreadId, Earlier>;
  /** The effects the top screen wanted after the last update, by `effectKey`. See `ScreenModule.wants`. */
  issued: ReadonlyMap<string, Effect>;
  /** Each machine's own shell. `shell` is their merge, and nothing else writes it. */
  machines: Machines;
  /** The screen stack. The last one is on the glasses. */
  nav: Nav;
  /** A short word in the strip's aside, such as `Sent`. Empty text shows nothing. See ./notice.ts. */
  notice: { id: number; text: string };
  /** Requests the operator answered here. Their questions stay, so a card keeps its text until it leaves. */
  answered: ReadonlySet<RuntimeRequestId>;
  /** Questions by request, read when a card opens. Null once gone at the server. */
  questions: ReadonlyMap<RuntimeRequestId, readonly Question[] | null>;
  /** Wall time in ms at the last `clock` msg, 0 before the first. */
  now: number;
  /** The operator's own phrases, for Quick reply. */
  phrases: Phrases;
  /** The device with the phone's hardware answers applied. Layout and the screens read it. */
  profile: Profile;
  /** The stop each thread's feed was read for, so a card reads its reply once per stop. */
  reads: ReadonlyMap<ThreadId, string>;
  rest: Rest;
  /** Never rest until the phone sends its settings, which it does at launch. */
  restSettings: RestSettings;
  /** When each working thread's run started, for those the HUD saw start. */
  runStarts: ReadonlyMap<ThreadId, string>;
  /** Every machine's threads in one shell, from `mergeMachines`. What the screens read. */
  shell: Shell;
  /** What the app runs on, for copy that names where the settings are. */
  surface: SurfaceKind;
  /** The latest prompt suggestion of each thread a screen wanted one for. See `suggestionFor`. */
  suggestions: ReadonlyMap<ThreadId, Suggestion | null>;
  /** How many takes were started, so each has its own id. */
  takes: number;
  /** What T-3PO's Undo took back, by T-3PO's thread, for the stop its card showed. A later stop shows its own reply. */
  undone: ReadonlyMap<ThreadId, { stop: string; titles: readonly string[] }>;
  /** The utterance on the voice screen, or null when there is none. */
  voice: Take | null;
  /** The operator's wake phrases: words that start with one go to T-3PO from any screen. */
  wake: readonly string[];
  /** The phone's setting: listen for a wake phrase while the display is awake, where the mic can stay open. */
  listenForName: boolean;
}

export const initialState = (profile: Profile = G2, surface: SurfaceKind = "glasses"): State => ({
  answered: new Set(),
  away: new Set(),
  connection: "connecting",
  cursor: 0,
  digests: new Map(),
  feeds: new Map(),
  histories: new Map(),
  issued: new Map(),
  machines: new Map(),
  nav: [{ kind: "home" }],
  notice: { id: 0, text: "" },
  questions: new Map(),
  now: 0,
  phrases: NO_PHRASES,
  profile,
  reads: new Map(),
  rest: { kind: "awake", id: 0 },
  restSettings: { afterMs: null, count: true },
  runStarts: new Map(),
  shell: emptyShell(),
  surface,
  suggestions: new Map(),
  takes: 0,
  undone: new Map(),
  voice: null,
  wake: WAKE_DEFAULTS,
  listenForName: false,
});

export interface Step {
  state: State;
  effects: Effect[];
}

export const top = (state: State): Screen => state.nav[state.nav.length - 1]!;

export const push = (state: State, screen: Screen): State => ({ ...state, nav: [...state.nav, screen] });

/** Drops the top screen. The root stays. */
export const pop = (state: State): State =>
  state.nav.length > 1 ? { ...state, nav: state.nav.slice(0, -1) as unknown as Nav } : state;

/** Swaps the top screen, the root included. */
export const replace = (state: State, screen: Screen): State => ({ ...state, nav: [...state.nav.slice(0, -1), screen] as unknown as Nav });

/** A screen: how it draws, and how it reacts while it is on top. */
export interface ScreenModule<S extends Screen> {
  view(state: State, screen: S): Page;
  /** Every Msg reaches the top screen after the data slices took it. Return nothing to get the default: double pops, or exits at the root. */
  update(state: State, screen: S, msg: Msg): Step | void;
  /** False once the data behind the screen is gone. The kernel then pops it, so a stale card is never answered. */
  alive?(state: State, screen: S): boolean;
  /**
   * Effects this screen needs while on top. Each is issued once, when it first appears, and
   * cancelled when it is no longer wanted, so a subscription here lasts exactly as long as the want.
   */
  wants?(state: State, screen: S): Effect[];
  /**
   * Where a hold sends the words from this screen. Null: nowhere, a hold does nothing. Absent:
   * T-3PO. The kernel's default hold handler asks here, so a screen needs no hold code.
   */
  talksTo?(state: State, screen: S): Destination | null;
}
