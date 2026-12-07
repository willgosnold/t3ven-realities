// What the phone page shows, as one value. The glasses read the same value while unpaired.
import type { PairError } from "../config/pairing.ts";
import type { Origin, Session } from "../config/session.ts";

export type Connection = "connecting" | "live" | "offline";

/** Live status the T3 client passes in. `needsYou` is null until the first shell snapshot. */
export interface Live {
  readonly connection: Connection;
  readonly needsYou: number | null;
}

/**
 * `keep` is a still-working session the operator is replacing early. The glasses stay connected
 * with it until the new pairing lands, and the form offers a way back to it.
 */
export type PhoneState =
  | { readonly kind: "unpaired"; readonly address: string; readonly notice: string | null; readonly keep: Session | null }
  | { readonly kind: "pairing"; readonly origin: Origin; readonly keep: Session | null }
  | { readonly kind: "paired"; readonly session: Session; readonly live: Live }
  | { readonly kind: "failed"; readonly error: PairError; readonly address: string; readonly keep: Session | null }
  | { readonly kind: "ended"; readonly session: Session; readonly reason: "expired" | "revoked" };

/** The session the app should be connected with in this state. */
export function activeSession(state: PhoneState): Session | null {
  if (state.kind === "paired") return state.session;
  return state.kind === "ended" ? null : state.keep;
}

export const hostOf = (origin: string) => origin.replace(/^https?:\/\//, "");

/**
 * The glasses' full-screen text while the app has no working session, or null once paired and
 * the HUD takes over. ASCII only.
 */
export function glassesText(state: PhoneState): string | null {
  if (state.kind === "paired" || activeSession(state)) return null;
  switch (state.kind) {
    case "pairing":
      return `T3ven Realities\n\nPairing with ${hostOf(state.origin)}...`;
    case "ended":
      return `T3ven Realities\n\nYour session with ${state.session.serverName} ended.\nOpen T3ven on your phone\nand pair again.`;
    case "unpaired":
    case "failed":
      return "T3ven Realities\n\nNot paired yet.\nOpen T3ven on your phone\nto pair with your T3 server.";
  }
}
