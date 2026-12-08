// The voice settings on the phone page, and where they live between launches.
import type { Store } from "../config/session.ts";

export interface VoiceSettings {
  /** Send the final text after a short countdown instead of waiting for a tap. Never for T-3PO. */
  readonly autoSend: boolean;
}

const KEY = "t3ven.voice.v1";

export async function loadVoice(store: Store): Promise<VoiceSettings> {
  const raw = await store.get(KEY).catch(() => null);
  try {
    return { autoSend: raw ? (JSON.parse(raw) as { autoSend?: unknown }).autoSend === true : false };
  } catch {
    return { autoSend: false };
  }
}

export const saveVoice = (store: Store, settings: VoiceSettings): Promise<void> => store.set(KEY, JSON.stringify(settings));
