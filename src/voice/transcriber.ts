// What the app needs from speech-to-text. The app holds a Transcriber and never learns which
// engine or service is behind it.

/** 16 kHz, signed 16-bit little-endian, mono PCM: what the glasses mic delivers. */
export type Pcm16 = Uint8Array;

export interface OpenOptions {
  /** The best guess so far for everything said since open. Each call replaces the last. */
  onPartial?: (text: string) => void;
  /** The session failed before end() was called. end() rejects with the same error. */
  onError?: (error: TranscriberError) => void;
}

export interface TranscriptionSession {
  push(pcm: Pcm16): void;
  /** No more audio. Resolves with the final text for the whole utterance. */
  end(): Promise<{ text: string }>;
  /** Drop the utterance. A pending end() rejects with kind "cancelled". */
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
