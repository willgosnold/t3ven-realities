// The voice settings on the phone page, and where they live between launches.
import type { Store } from "../config/session.ts";

/** Who writes down what the operator says: our ear, or T3 Code's own speech-to-text. */
export type SpeechEngine = "ear" | "t3";

export interface VoiceSettings {
  /** Send the final text after a short countdown instead of waiting for a tap. Never for T-3PO. */
  readonly autoSend: boolean;
  /** Which engine transcribes. The ear unless the operator chose T3. */
  readonly engine: SpeechEngine;
  /** With T3 transcribing, which correction rewrites the final: the ear's or T3's cleanup. */
  readonly correction: SpeechEngine;
}

const KEY = "t3ven.voice.v1";
export const VOICE_DEFAULTS: VoiceSettings = { autoSend: false, engine: "ear", correction: "ear" };

const engineOf = (v: unknown): SpeechEngine => (v === "t3" ? "t3" : "ear");

export async function loadVoice(store: Store): Promise<VoiceSettings> {
  const raw = await store.get(KEY).catch(() => null);
  try {
    const v = (raw ? JSON.parse(raw) : {}) as Record<string, unknown>;
    return { autoSend: v.autoSend === true, engine: engineOf(v.engine), correction: engineOf(v.correction) };
  } catch {
    return VOICE_DEFAULTS;
  }
}

export const saveVoice = (store: Store, settings: VoiceSettings): Promise<void> => store.set(KEY, JSON.stringify(settings));
