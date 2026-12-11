// Where the phone page and the HUD meet: one T3 client for the phone's session, the live status
// the phone shows, and the screen stack kept across cold starts.
import type { Session } from "../config/session.ts";
import { screens } from "../hud/screens/index.ts";
import { deck } from "../hud/shell.ts";
import type { Screen, State } from "../hud/state.ts";
import { activeSession, unpaired, type Live, type PhoneState, type Unpaired } from "../phone/state.ts";

export interface Link<C> {
  /** The client for the current session, or null while unpaired. */
  readonly client: C | null;
  /** Converges on what the phone state asks for. Calling it again with the same state does nothing. */
  follow(state: PhoneState): void;
}

export interface LinkDeps<C> {
  connect(session: Session): C;
  /** The HUD starts over: on home when `why` is null, else on the pair screen saying why. */
  reset(why: Unpaired | null): void;
}

const sameSession = (a: Session | null, b: Session | null) => a?.origin === b?.origin && a?.token === b?.token;

export function createLink<C extends { close(): void }>(deps: LinkDeps<C>): Link<C> {
  let session: Session | null = null;
  let client: C | null = null;
  let shown: string | undefined;

  return {
    get client() {
      return client;
    },
    follow(state) {
      const next = activeSession(state);
      const why = unpaired(state);
      const key = JSON.stringify(why);
      if (!sameSession(next, session)) {
        client?.close();
        client = null;
        session = next;
        deps.reset(why);
        if (next) client = deps.connect(next);
      } else if (key !== shown) {
        deps.reset(why);
      }
      shown = key;
    },
  };
}

/** What the phone page shows: the connection, and once the shell has arrived, how many cards wait on Now. */
export function liveStatus(state: State): Live {
  return { connection: state.connection, needsYou: state.shell.sequence < 0 ? null : deck(state).length };
}

export const NAV_KEY = "t3ven.nav.v1";

/** The screens above home, as stored. Null when home is not the root, so there is nothing to keep. */
export function saveNav(state: State): string | null {
  return state.nav[0].kind === "home" ? JSON.stringify(state.nav.slice(1)) : null;
}

const scalar = (v: unknown) => v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean";
/** A field of a stored screen: a scalar, a list of scalars, or a record of scalars such as Thread's `spot`. */
const plain = (v: unknown) =>
  scalar(v) || (Array.isArray(v) ? v.every(scalar) : typeof v === "object" && v !== null && Object.values(v).every(scalar));

/**
 * How a screen comes back after a cold start, where it must not come back as it was. A question
 * card starts over at its first question: picks the operator made before are not on screen to see.
 */
const AFTER_COLD_START: { [K in Screen["kind"]]?: (s: Extract<Screen, { kind: K }>) => Screen } = {
  question: (s) => ({ ...s, picked: [], full: false }),
  // The reader's edge waits on a read that did not survive the restart.
  thread: (s) => (s.spot?.kind === "edge" ? { kind: "thread", threadId: s.threadId } : s),
};

const restart = <S extends Screen>(s: S): Screen => (AFTER_COLD_START[s.kind] as ((s: S) => Screen) | undefined)?.(s) ?? s;

/** The stored screens, without any that do not decode as a known screen above the root. */
export function readNav(raw: string | null): Screen[] {
  let value: unknown;
  try {
    value = JSON.parse(raw ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  // The first-day check starts over from the phone; it never comes back half done.
  const known = new Set(Object.keys(screens).filter((k) => k !== "check" && k !== "home" && k !== "pair"));
  const screen = (v: unknown): v is Screen =>
    typeof v === "object" && v !== null && known.has(String((v as { kind?: unknown }).kind)) && Object.values(v).every(plain);
  const decoded: Screen[] = [];
  for (const v of value) {
    if (!screen(v)) break;
    decoded.push(restart(v));
  }
  return decoded;
}
