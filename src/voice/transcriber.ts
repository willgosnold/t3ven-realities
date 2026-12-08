// What the app needs from speech-to-text. The app holds a Transcriber and never learns which
// engine or service is behind it.

/** 16 kHz, signed 16-bit little-endian, mono PCM: what the glasses mic delivers. */
export type Pcm16 = Uint8Array;

/**
 * A word the operator is likely to say, spelled as it should be written. `aliases` are spellings
 * the recognizer writes for it instead. A plain string is a term with no aliases.
 */
export type Word = string | { readonly term: string; readonly aliases: readonly string[] };

export const termOf = (word: Word): string => (typeof word === "string" ? word : word.term);

/** Rewrites a final with what the session knows. Resolves null when it has nothing better. */
export type Corrector = (text: string, session: { words: readonly Word[]; context: readonly string[] }) => Promise<string | null>;

export interface OpenOptions {
  /** Names the operator is likely to say: project names, thread titles, jargon. */
  hints?: readonly Word[];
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
