// Where the phone page and the HUD meet: one T3 client for the phone's session, the live status
// the phone shows, and the screen stack kept across cold starts.
import type { Session } from "../config/session.ts";
import { screens } from "../hud/screens/index.ts";
import { attentionCounts } from "../hud/shell.ts";
import type { Screen, State } from "../hud/state.ts";
import { activeSession, glassesText, type Live, type PhoneState } from "../phone/state.ts";

export interface Link<C> {
  /** The client for the current session, or null while unpaired. */
  readonly client: C | null;
  /** Converges on what the phone state asks for. Calling it again with the same state does nothing. */
  follow(state: PhoneState): void;
}

export interface LinkDeps<C> {
  connect(session: Session): C;
  /** The HUD starts over: on home when `pairText` is null, else on the pair screen showing it. */
  reset(pairText: string | null): void;
}

const sameSession = (a: Session | null, b: Session | null) => a?.origin === b?.origin && a?.token === b?.token;

export function createLink<C extends { close(): void }>(deps: LinkDeps<C>): Link<C> {
  let session: Session | null = null;
  let client: C | null = null;
  let shown: string | null | undefined;

  return {
    get client() {
      return client;
    },
    follow(state) {
      const next = activeSession(state);
      const text = glassesText(state);
      if (!sameSession(next, session)) {
        client?.close();
        client = null;
        session = next;
        deps.reset(text);
        if (next) client = deps.connect(next);
      } else if (text !== shown) {
        deps.reset(text);
      }
      shown = text;
    },
  };
}

/** What the phone page shows: the connection, and once the shell has arrived, how many threads the home strip counts as news. */
export function liveStatus(state: State): Live {
  if (state.shell.sequence < 0) return { connection: state.connection, needsYou: null };
  const needsYou = attentionCounts(state.shell)
    .filter((c) => c.class.news)
    .reduce((sum, c) => sum + c.count, 0);
  return { connection: state.connection, needsYou };
}

export const NAV_KEY = "t3ven.nav.v1";

/** The screens above home, as stored. Null when home is not the root, so there is nothing to keep. */
export function saveNav(state: State): string | null {
  return state.nav[0].kind === "home" ? JSON.stringify(state.nav.slice(1)) : null;
}

const scalar = (v: unknown) => typeof v === "string" || typeof v === "number" || typeof v === "boolean";
const plain = (v: unknown) => scalar(v) || (Array.isArray(v) && v.every(scalar));

/**
 * How a screen comes back after a cold start, where it must not come back as it was. A question
 * card starts over at its first question: picks the operator made before are not on screen to see.
 */
const AFTER_COLD_START: { [K in Screen["kind"]]?: (s: Extract<Screen, { kind: K }>) => Screen } = {
  question: (s) => ({ ...s, picked: [], full: false }),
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
  const known = new Set(Object.keys(screens).filter((k) => k !== "home" && k !== "pair"));
  const screen = (v: unknown): v is Screen =>
    typeof v === "object" && v !== null && known.has(String((v as { kind?: unknown }).kind)) && Object.values(v).every(plain);
  const decoded: Screen[] = [];
  for (const v of value) {
    if (!screen(v)) break;
    decoded.push(restart(v));
  }
  return decoded;
}
