// The ear's WebSocket server. One socket per utterance, protocol in src/voice/protocol.ts.
import { timingSafeEqual } from "node:crypto";
import type { Server, ServerWebSocket } from "bun";
import { CLOSE_UNAUTHORIZED, SAMPLE_RATE, decodeClientMessage, type ServerMessage } from "../src/voice/protocol.ts";

/** Decodes a whole utterance buffer of 16 kHz mono float samples. */
export interface Engine {
  /** Fast and rough, called again and again while the operator speaks. */
  partial(samples: Float32Array): Promise<string>;
  /** The best text for the whole utterance, called once on release. */
  final(samples: Float32Array): Promise<string>;
}

export interface EarOptions {
  hostname: string;
  port: number;
  secret: string;
  engine: Engine;
  /** Start a new partial decode once this much new audio has arrived. */
  partialEveryMs?: number;
}

type Phase = "awaiting-start" | "listening" | "finishing" | "closed";

interface Utterance {
  phase: Phase;
  chunks: Float32Array[];
  samples: number;
  carry: number | null;
  partialFrom: number;
  partialInFlight: Promise<void> | null;
  lastPartial: string;
  startTimer: ReturnType<typeof setTimeout> | null;
}

const START_TIMEOUT_MS = 5_000;

export function serveEar({ hostname, port, secret, engine, partialEveryMs = 300 }: EarOptions): Server<Utterance> {
  const expected = Buffer.from(secret);
  const partialEvery = (partialEveryMs * SAMPLE_RATE) / 1000;
  const authorized = (given: string) => {
    const g = Buffer.from(given);
    return g.length === expected.length && timingSafeEqual(g, expected);
  };

  type Socket = ServerWebSocket<Utterance>;
  const send = (ws: Socket, m: ServerMessage) => ws.send(JSON.stringify(m));
  const fail = (ws: Socket, text: string, code = 1011) => {
    if (ws.data.phase === "closed") return;
    ws.data.phase = "closed";
    send(ws, { type: "error", text });
    ws.close(code, text.slice(0, 120));
  };
  const audio = (u: Utterance) => {
    const all = new Float32Array(u.samples);
    let at = 0;
    for (const c of u.chunks) {
      all.set(c, at);
      at += c.length;
    }
    return all;
  };

  function append(u: Utterance, bytes: Uint8Array) {
    let data = bytes;
    if (u.carry !== null) {
      data = new Uint8Array(bytes.length + 1);
      data[0] = u.carry;
      data.set(bytes, 1);
      u.carry = null;
    }
    if (data.length % 2) u.carry = data[data.length - 1]!;
    const view = new DataView(data.buffer, data.byteOffset, data.length - (data.length % 2));
    const chunk = new Float32Array(view.byteLength / 2);
    for (let i = 0; i < chunk.length; i++) chunk[i] = view.getInt16(i * 2, true) / 32768;
    u.chunks.push(chunk);
    u.samples += chunk.length;
  }

  function maybePartial(ws: Socket) {
    const u = ws.data;
    if (u.phase !== "listening" || u.partialInFlight || u.samples - u.partialFrom < partialEvery) return;
    u.partialFrom = u.samples;
    u.partialInFlight = engine.partial(audio(u)).then(
      (text) => {
        u.partialInFlight = null;
        if (u.phase !== "listening" || !text || text === u.lastPartial) return maybePartial(ws);
        u.lastPartial = text;
        send(ws, { type: "partial", text });
        maybePartial(ws);
      },
      (e: unknown) => {
        u.partialInFlight = null;
        fail(ws, `partial decode failed: ${String(e)}`);
      },
    );
  }

  async function finish(ws: Socket) {
    const u = ws.data;
    u.phase = "finishing";
    await u.partialInFlight;
    if (u.phase !== "finishing") return;
    try {
      const text = await engine.final(audio(u));
      if (u.phase !== "finishing") return;
      u.phase = "closed";
      send(ws, { type: "final", text });
      ws.close(1000);
    } catch (e) {
      fail(ws, `final decode failed: ${String(e)}`);
    }
  }

  return Bun.serve<Utterance>({
    hostname,
    port,
    fetch(req, server) {
      const fresh: Utterance = { phase: "awaiting-start", chunks: [], samples: 0, carry: null, partialFrom: 0, partialInFlight: null, lastPartial: "", startTimer: null };
      if (server.upgrade(req, { data: fresh })) return undefined;
      return new Response("t3ven ear: connect with a WebSocket\n");
    },
    websocket: {
      open(ws) {
        ws.data.startTimer = setTimeout(() => fail(ws, "no start message", 1008), START_TIMEOUT_MS);
      },
      message(ws, message) {
        const u = ws.data;
        if (typeof message !== "string") {
          if (u.phase === "listening") {
            append(u, message);
            maybePartial(ws);
          } else if (u.phase === "awaiting-start") fail(ws, "audio before start", 1008);
          return;
        }
        const m = decodeClientMessage(message);
        if (m?.type === "start" && u.phase === "awaiting-start") {
          clearTimeout(u.startTimer!);
          if (!authorized(m.secret)) return fail(ws, "unauthorized", CLOSE_UNAUTHORIZED);
          u.phase = "listening";
        } else if (m?.type === "end" && u.phase === "listening") void finish(ws);
        else fail(ws, `unexpected message in ${u.phase}`, 1008);
      },
      close(ws) {
        clearTimeout(ws.data.startTimer!);
        ws.data.phase = "closed";
      },
    },
  });
}
