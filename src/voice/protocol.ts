// The ear wire protocol. One WebSocket per utterance.
//
//   client -> ear  text   {"type":"start","secret":"..."}   first message, always
//   client -> ear  binary 16 kHz s16le mono PCM, any frame size
//   client -> ear  text   {"type":"end"}                    the operator released
//   ear -> client  text   {"type":"partial","text":"..."}   zero or more
//   ear -> client  text   {"type":"final","text":"..."}     once, then the ear closes
//   ear -> client  text   {"type":"error","text":"..."}     then the ear closes
//
// Closing the socket early cancels the utterance.

export const SAMPLE_RATE = 16_000;
export const CLOSE_UNAUTHORIZED = 4401;

export type ClientMessage = { type: "start"; secret: string } | { type: "end" };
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
  if (m?.type === "start" && typeof m.secret === "string") return { type: "start", secret: m.secret };
  if (m?.type === "end") return { type: "end" };
  return null;
}
