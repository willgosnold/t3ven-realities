// The ear wire protocol. One WebSocket per utterance.
//
//   client -> ear  text   {"type":"start","secret":"...","hints":["T-3PO",...]}   first, always
//   client -> ear  binary 16 kHz s16le mono PCM, any frame size
//   client -> ear  text   {"type":"end"}                    the operator is done (optional)
//   ear -> client  text   {"type":"partial","text":"..."}   zero or more
//   ear -> client  text   {"type":"final","text":"..."}     once, then the ear closes
//
// The ear sends the final by itself after speech and then silence, and at the length cap, so an
// utterance never depends on the end message arriving.
//   ear -> client  text   {"type":"error","text":"..."}     then the ear closes
//
// Closing the socket early cancels the utterance.

export const SAMPLE_RATE = 16_000;
export const CLOSE_UNAUTHORIZED = 4401;

export const MAX_HINTS = 200;
export const MAX_HINT_LENGTH = 80;

export type ClientMessage = { type: "start"; secret: string; hints: string[] } | { type: "end" };
export type ServerMessage = { type: "partial" | "final" | "error"; text: string };

const SERVER_TYPES = new Set(["partial", "final", "error"]);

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
    return { type: "start", secret: m.secret, hints: hints.slice(0, MAX_HINTS) };
  }
  if (m?.type === "end") return { type: "end" };
  return null;
}
