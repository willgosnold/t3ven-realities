// The voice settings on the phone page, and where they live between launches.
import type { Store } from "../config/session.ts";

/** Who writes down what the operator says, or who corrects it: our ear, or T3 Code. */
export type SpeechBy = "ear" | "t3";

export interface VoiceSettings {
  /** Send the final text after a short countdown instead of waiting for a tap. Never for T-3PO. */
  readonly autoSend: boolean;
  /** Which speech-to-text transcribes. The ear unless the operator chose T3's. */
  readonly speech: SpeechBy;
  /** With T3's speech, which correction rewrites the final: the ear's or T3's cleanup. */
  readonly correctedBy: SpeechBy;
  /** Listen for T-3PO's name while the display is awake. Only where the mic can stay open (`openMic`). */
  readonly listen: boolean;
}

const KEY = "t3ven.voice.v1";
export const VOICE_DEFAULTS: VoiceSettings = { autoSend: false, speech: "ear", correctedBy: "ear", listen: true };

const by = (v: unknown): SpeechBy => (v === "t3" ? "t3" : "ear");

export async function loadVoice(store: Store): Promise<VoiceSettings> {
  const raw = await store.get(KEY).catch(() => null);
  try {
    const v = (raw ? JSON.parse(raw) : {}) as Record<string, unknown>;
    return { autoSend: v.autoSend === true, speech: by(v.speech), correctedBy: by(v.correctedBy), listen: v.listen !== false };
  } catch {
    return VOICE_DEFAULTS;
  }
}

export const saveVoice = (store: Store, settings: VoiceSettings): Promise<void> => store.set(KEY, JSON.stringify(settings));
