// The ear wire protocol. One WebSocket per utterance.
//
//   client -> ear  text   {"type":"start","secret":"...","hints":["T-3PO",...],"context":[...],"revise":true}
//                         first, always; context (the thread's last lines) and revise are optional
//                         with "text", the ear takes it as the final and only revises it: no audio
//                         with "practice":true, a replayed take: the ear learns nothing from it
//   client -> ear  binary 16 kHz s16le mono PCM, any frame size
//   client -> ear  text   {"type":"end"}                    the operator is done (optional)
//   ear -> client  text   {"type":"partial","text":"..."}   zero or more
//   ear -> client  text   {"type":"final","text":"..."}     once
//   ear -> client  text   {"type":"revised","text":"..."}   at most once, within REVISE_WITHIN_MS of
//                         the final, when revise was asked for; then the ear closes
//   ear -> client  text   {"type":"error","text":"..."}     then the ear closes
//
// Wake mode: a start with "wake":{"phrases":[...]} spots instead (ear/wake.ts). The ear sends
// nothing at all for speech that does not start with a phrase, and keeps none of it. When a stretch
// does, it sends {"type":"woke","text":""} and the socket goes on as an ordinary take of that
// stretch, without a revision: partials, then the final.
//
// The ear sends the final by itself after speech and then silence, and at the length cap, so an
// utterance never depends on the end message arriving. Closing the socket early cancels.

export const SAMPLE_RATE = 16_000;
export const CLOSE_UNAUTHORIZED = 4401;

export const MAX_HINTS = 200;
export const MAX_HINT_LENGTH = 80;
export const MAX_CONTEXT_LINES = 20;
export const MAX_CONTEXT_LENGTH = 200;
/** A revision later than this after the final is never sent: the screen has moved on. */
export const REVISE_WITHIN_MS = 1500;

export type ClientMessage = { type: "start"; secret: string; hints: string[]; context: string[]; revise: boolean; text?: string; wake?: { phrases: string[] }; practice?: boolean } | { type: "end" };
export type ServerMessage = { type: "partial" | "final" | "revised" | "error" | "woke"; text: string };

const SERVER_TYPES = new Set(["partial", "final", "revised", "error", "woke"]);

function parse(raw: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function decodeServerMessage(raw: string): ServerMessage | null {
  const m = parse(raw);
  if (!m || typeof m.type !== "string" || !SERVER_TYPES.has(m.type) || typeof m.text !== "string") return null;
  return { type: m.type as ServerMessage["type"], text: m.text };
}

export function decodeClientMessage(raw: string): ClientMessage | null {
  const m = parse(raw);
  if (m?.type === "start" && typeof m.secret === "string") {
    const hints = Array.isArray(m.hints) ? m.hints.filter((h): h is string => typeof h === "string" && h.length <= MAX_HINT_LENGTH) : [];
    const context = Array.isArray(m.context) ? m.context.filter((l): l is string => typeof l === "string").map((l) => l.slice(0, MAX_CONTEXT_LENGTH)) : [];
    const start: ClientMessage = { type: "start", secret: m.secret, hints: hints.slice(0, MAX_HINTS), context: context.slice(-MAX_CONTEXT_LINES), revise: m.revise === true, ...(m.practice === true && { practice: true }) };
    const wake = m.wake as { phrases?: unknown } | undefined;
    const phrases = Array.isArray(wake?.phrases) ? wake.phrases.filter((p): p is string => typeof p === "string" && p.length <= 40).slice(0, 8) : null;
    if (phrases?.length) return { ...start, revise: false, wake: { phrases } };
    return typeof m.text === "string" ? { ...start, text: m.text } : start;
  }
  if (m?.type === "end") return { type: "end" };
  return null;
}
