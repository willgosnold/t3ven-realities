// What the app needs from speech-to-text. The app holds a Transcriber and never learns which
// engine or service is behind it.
import type { Word } from "./lexicon.ts";

/** 16 kHz, signed 16-bit little-endian, mono PCM: what the glasses mic delivers. */
export type Pcm16 = Uint8Array;

/**
 * A word the operator is likely to say, spelled as it should be written: a lexicon `Word` with the
 * spellings the recognizer writes for it instead, or a plain string, a term with no aliases.
 */
export type Hint = string | Word;

export const termOf = (hint: Hint): string => (typeof hint === "string" ? hint : hint.term);

/** Rewrites a final with what the session knows. Resolves null when it has nothing better. */
export type Corrector = (text: string, session: { words: readonly Hint[]; context: readonly string[] }) => Promise<string | null>;

export interface OpenOptions {
  /** Names the operator is likely to say: project names, thread titles, jargon. */
  hints?: readonly Hint[];
  /** The best guess so far for everything said since open. Each call replaces the last. */
  onPartial?: (text: string) => void;
  /**
   * The utterance is over and this is its text. Fires when end() was called, and also when the
   * transcriber ended it by itself: after speech and then silence, or at the length cap.
   */
  onFinal?: (text: string) => void;
  /** The destination thread's last lines, newest last. They help the ear correct the final. */
  context?: readonly string[];
  /** Ask the ear to correct the final once it is out, through onRevised. */
  revise?: boolean;
  /**
   * The final, corrected: misheard names and jargon fixed, fillers dropped. It replaces the final
   * on screen. At most once, and within REVISE_WITHIN_MS of onFinal, or never.
   */
  onRevised?: (text: string) => void;
  /**
   * Spot instead of transcribe: the session hears nothing until speech starts with one of
   * `phrases`, then calls `onWoke` and goes on as a take of that speech. Only the ear spots.
   */
  wake?: { phrases: readonly string[]; onWoke(): void };
  /** The session failed. end() rejects with the same error. Not called for cancel(). */
  onError?: (error: TranscriberError) => void;
}

export interface TranscriptionSession {
  push(pcm: Pcm16): void;
  /** No more audio. Resolves with the final text, also when the transcriber ended it first. */
  end(): Promise<{ text: string }>;
  /** Drop the utterance. A pending end() rejects with kind "cancelled". After the final, drops the revision. */
  cancel(): void;
}

export interface Transcriber {
  open(options?: OpenOptions): TranscriptionSession;
}

export type TranscriberErrorKind = "unreachable" | "unauthorized" | "failed" | "cancelled";

export class TranscriberError extends Error {
  constructor(
    readonly kind: TranscriberErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "TranscriberError";
  }
}
