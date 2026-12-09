// What the phone page shows, as one value. The glasses read the same value while unpaired.
import type { MachineView } from "../config/machines.ts";
import type { PairError } from "../config/pairing.ts";
import type { Origin, Session } from "../config/session.ts";

export type Connection = "connecting" | "live" | "offline";

/** Live status the T3 client passes in. `needsYou` is null until the first shell snapshot. */
export interface Live {
  readonly connection: Connection;
  readonly needsYou: number | null;
  /** The other machines the home server links to, each with its state. Absent or empty: one machine. */
  readonly machines?: readonly MachineView[];
}

/**
 * `keep` is a still-working session the operator is replacing early. The glasses stay connected
 * with it until the new pairing lands, and the form offers a way back to it.
 */
export type PhoneState =
  | { readonly kind: "unpaired"; readonly address: string; readonly notice: string | null; readonly keep: Session | null }
  | { readonly kind: "pairing"; readonly origin: Origin; readonly keep: Session | null; readonly tailnet?: true }
  | { readonly kind: "paired"; readonly session: Session; readonly live: Live }
  | { readonly kind: "failed"; readonly error: PairError; readonly address: string; readonly keep: Session | null }
  | { readonly kind: "ended"; readonly session: Session; readonly reason: "expired" | "revoked" };

/** The session the app should be connected with in this state. */
export function activeSession(state: PhoneState): Session | null {
  if (state.kind === "paired") return state.session;
  return state.kind === "ended" ? null : state.keep;
}

export const hostOf = (origin: string) => origin.replace(/^https?:\/\//, "");

/** Why the app has no working session, as the pair screen tells it. */
export type Unpaired = { readonly kind: "unpaired" } | { readonly kind: "pairing"; readonly host: string } | { readonly kind: "ended"; readonly server: string };

/** Why the HUD cannot show threads yet, or null once paired and the HUD takes over. */
export function unpaired(state: PhoneState): Unpaired | null {
  if (state.kind === "paired" || activeSession(state)) return null;
  switch (state.kind) {
    case "pairing":
      return { kind: "pairing", host: hostOf(state.origin) };
    case "ended":
      return { kind: "ended", server: state.session.serverName };
    case "unpaired":
    case "failed":
      return { kind: "unpaired" };
  }
}
