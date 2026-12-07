// The kernel's data: one State, the Msgs that change it, the Effects it asks for. Keep each
// union in alphabetical order so parallel features add lines in different places.
import type {
  ApprovalDecision,
  ConnectionStatus,
  Reply,
  RuntimeRequestId,
  ShellItem,
  ThreadId,
} from "../t3/types.ts";
import type { Page } from "./page.ts";
import { emptyShell, type Shell } from "./shell.ts";

/** One member per screen. The registry in ./screens/index.ts maps each `kind` to its module. */
export type Screen =
  | { kind: "approve"; threadId: ThreadId; requestId: RuntimeRequestId }
  | { kind: "home" }
  | { kind: "thread"; threadId: ThreadId };

/** What a list row stands for. A tap carries the target of the row that was on the glasses. */
export type Target =
  | { kind: "decide"; threadId: ThreadId; requestId: RuntimeRequestId; decision: ApprovalDecision }
  | { kind: "thread"; threadId: ThreadId };

/** Which input surface a gesture came from, when the event says. */
export type Source = "left" | "right" | "ring";

export type Msg =
  | { type: "double"; source?: Source }
  | { type: "hold.end"; source?: Source }
  | { type: "hold.start"; source?: Source }
  | { type: "scroll"; edge: "top" | "bottom"; source?: Source }
  | { type: "t3.connection"; status: ConnectionStatus }
  | { type: "t3.reply"; threadId: ThreadId; at: string; reply: Reply | null }
  | { type: "t3.shell"; items: ShellItem[] }
  | { type: "tap"; target: Target | null; source?: Source };

export const INPUT_MSGS: ReadonlySet<Msg["type"]> = new Set(["double", "hold.end", "hold.start", "scroll", "tap"]);

/** Plain data. A driver in src/app/drivers.ts runs each type. */
export type Effect =
  | { type: "app.exit" }
  | { type: "t3.fetchReply"; threadId: ThreadId; at: string }
  | { type: "t3.respond"; threadId: ThreadId; requestId: RuntimeRequestId; decision: ApprovalDecision };

/** A fetched reply, tagged with the thread's `updatedAt` it was read at. */
export interface ReplyEntry {
  at: string;
  reply: Reply | null;
}

export type Nav = readonly [Screen, ...Screen[]];

export interface State {
  connection: ConnectionStatus;
  /** Keys of the effects the top screen wanted after the last update. See `ScreenModule.wants`. */
  issued: ReadonlySet<string>;
  /** The screen stack. The last one is on the glasses. */
  nav: Nav;
  replies: ReadonlyMap<ThreadId, ReplyEntry>;
  shell: Shell;
}

export const initialState = (): State => ({
  connection: "connecting",
  issued: new Set(),
  nav: [{ kind: "home" }],
  replies: new Map(),
  shell: emptyShell(),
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
  /** Effects this screen needs while on top. Each is issued once, when it first appears. */
  wants?(state: State, screen: S): Effect[];
}
