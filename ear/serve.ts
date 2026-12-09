// The ear's WebSocket server. One socket per utterance, protocol in src/voice/protocol.ts.
// It answers on any path, so it works behind a reverse proxy that mounts it under a prefix
// (Tailscale Serve --set-path /ear) whether or not the proxy strips the prefix. Plain HTTP routes
// sit beside it: GET .../record, the recorder page; POST .../corpus, one recording with its text;
// GET and PUT .../settings, the ear's models; GET .../v1/corrections, how often the correction
// arrived in time (ear/corrections.ts); GET and POST .../lexicon, the operator's words and
// one change to them from the Words page; and GET .../round, the recorder's next round made of
// those words. A recording teaches the lexicon as it lands: the engine writes it out with no hints
// and the store keeps that (ear/learn.ts). All but the page take the same secret as a socket,
// or none from the operator over the tailnet (tailnet/trust.ts); GET .../whoami says which.
import { timingSafeEqual } from "node:crypto";
import type { Server, ServerWebSocket } from "bun";
import { CLOSE_UNAUTHORIZED, REVISE_WITHIN_MS, SAMPLE_RATE, decodeClientMessage, type ServerMessage } from "../src/voice/protocol.ts";
import { decodeEdit, EAR_LIMITS, forTake, guessed, keyOf, type Word } from "../src/voice/lexicon.ts";
import { saveRecording } from "./corpus.ts";
import { samplesOf } from "./learn.ts";
import { roundOf } from "./round.ts";
import { asWords, near } from "./hints.ts";
import type { LexiconStore } from "./lexicon.ts";
import type { Reviser } from "./revise.ts";
import type { EarSettingsControl } from "./settings.ts";
import { readTimings, summarize, type TimingLog } from "./corrections.ts";
import { spotter, type Spotter, type Woke } from "./wake.ts";
import { caller, funnelRefused, type Trust } from "../tailnet/trust.ts";

/** "waiting" before any speech, "speaking" during it and short pauses, "ended" after a long enough silence. */
export type SpeechState = "waiting" | "speaking" | "ended";

/** Speech-to-text behind the ear. Decodes take the whole utterance as 16 kHz mono float samples. */
export interface Engine {
  /** Fast and rough, called again and again while the operator speaks. */
  partial(samples: Float32Array, hints: readonly Word[]): Promise<string>;
  /** The best text for the whole utterance, called once when it ends. */
  final(samples: Float32Array, hints: readonly Word[]): Promise<string>;
  /** A fresh end-of-speech detector for one utterance. Feed it every chunk in order. */
  speechEnd(): { push(samples: Float32Array): SpeechState };
}

export interface EarOptions {
  hostname: string;
  port: number;
  secret: string;
  engine: Engine;
  /** Start a new partial decode once this much new audio has arrived. */
  partialEveryMs?: number;
  /** End an utterance in which nobody has spoken after this long. */
  noSpeechMs?: number;
  /** End any utterance at this length. */
  maxUtteranceMs?: number;
  /** Corrects finals for sessions that ask for it. Without it no session gets a revision. */
  reviser?: Reviser;
  /** Where POST .../corpus stores recordings. Without it the route is off. */
  corpusDir?: string;
  /** The page GET .../record serves. */
  recordPage?: string;
  /** The operator's words, merged into every take's hints. Without it .../lexicon is off. */
  lexicon?: LexiconStore;
  /** The models the phone page reads and changes at .../settings. Without it the route is off. */
  settings?: EarSettingsControl;
  /** Counts every correction asked for in `log`, and serves every writer's counts in `dir`. Without it .../v1/corrections is off. */
  timings?: { log: TimingLog; dir: string };
  /** The operator, who needs no secret through Tailscale Serve. Null: the secret only. */
  trust?: Trust | null;
}

type Phase = "awaiting-start" | "spotting" | "listening" | "finishing" | "closed";

interface Utterance {
  /** The operator asked over the tailnet, so the start message needs no secret. */
  operator: boolean;
  phase: Phase;
  /** The session's hints merged with the lexicon. */
  hints: readonly Word[];
  /** The terms the app sent: the session's own. */
  session: ReadonlySet<string>;
  context: readonly string[];
  revise: boolean;
  /** A replayed take, not the operator speaking: its corrections are not the operator's words. */
  practice: boolean;
  speech: ReturnType<Engine["speechEnd"]> | null;
  chunks: Float32Array[];
  samples: number;
  carry: number | null;
  partialFrom: number;
  /** Where partials start: a little before the first speech. Null until someone speaks. */
  speechFrom: number | null;
  decodingPartial: boolean;
  lastPartial: string;
  startTimer: ReturnType<typeof setTimeout> | null;
  /** Listening for a wake phrase. Null for a take. */
  spot: Spotter | null;
}

const START_TIMEOUT_MS = 5_000;
/** Audio kept before the moment the detector first hears speech, which it notices late. */
const SPEECH_LEAD_MS = 800;
const samplesIn = (ms: number) => (ms * SAMPLE_RATE) / 1000;

const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, PUT", "access-control-allow-headers": "authorization, content-type" };

export function serveEar({ hostname, port, secret, engine, reviser, partialEveryMs = 300, noSpeechMs = 8_000, maxUtteranceMs = 60_000, corpusDir, recordPage, settings, lexicon, timings, trust = null }: EarOptions): Server<Utterance> {
  const expected = Buffer.from(secret);
  const authorized = (given: string) => {
    const g = Buffer.from(given);
    return g.length === expected.length && timingSafeEqual(g, expected);
  };
  const allowed = (req: Request) => caller(req.headers, trust).kind === "operator" || authorized(req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "");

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

  function append(u: Utterance, bytes: Uint8Array): Float32Array {
    const chunk = samplesOfBytes(u, bytes);
    u.chunks.push(chunk);
    u.samples += chunk.length;
    return chunk;
  }

  /** s16le bytes to float samples. A frame may end mid-sample; its odd byte waits for the next frame. */
  function samplesOfBytes(u: Utterance, bytes: Uint8Array): Float32Array {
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
    return chunk;
  }

  /** Wake mode. Nothing of a stretch is sent, kept or logged until it starts with a phrase. */
  function spotHear(ws: Socket, bytes: Uint8Array) {
    const u = ws.data;
    u.spot!.hear(samplesOfBytes(u, bytes));
    spotRead(ws);
  }

  function spotRead(ws: Socket) {
    const u = ws.data;
    const due = u.spot?.due();
    if (!due) return;
    (due.careful ? engine.final(due.audio, u.hints) : engine.partial(due.audio, u.hints)).then(
      (text) => {
        if (u.phase !== "spotting") return;
        const woke = u.spot!.heard(text);
        if (woke) wake(ws, woke);
        else spotRead(ws);
      },
      (e: unknown) => fail(ws, `partial decode failed: ${String(e)}`),
    );
  }

  /** The stretch named T-3PO: the socket becomes a take of it, or of what comes next when it already ended. */
  function wake(ws: Socket, w: Woke) {
    const u = ws.data;
    u.spot = null;
    send(ws, { type: "woke", text: "" });
    if (w.ended) {
      Object.assign(u, { phase: "listening", speech: engine.speechEnd(), chunks: [], samples: 0, speechFrom: null, partialFrom: 0, lastPartial: "" });
      return;
    }
    Object.assign(u, { phase: "listening", speech: w.detector, chunks: [w.audio], samples: w.audio.length, speechFrom: 0, partialFrom: w.audio.length, lastPartial: w.text });
    send(ws, { type: "partial", text: w.text });
    maybePartial(ws);
  }

  function maybePartial(ws: Socket) {
    const u = ws.data;
    if (u.phase !== "listening" || u.decodingPartial || u.speechFrom === null || u.samples - u.partialFrom < samplesIn(partialEveryMs)) return;
    u.partialFrom = u.samples;
    u.decodingPartial = true;
    // The partial model loses words after a long silence, and the operator taps before speaking.
    engine.partial(audio(u).subarray(u.speechFrom), u.hints).then(
      (text) => {
        u.decodingPartial = false;
        if (u.phase === "listening" && text && text !== u.lastPartial) {
          u.lastPartial = text;
          send(ws, { type: "partial", text });
        }
        maybePartial(ws);
      },
      (e: unknown) => {
        u.decodingPartial = false;
        fail(ws, `partial decode failed: ${String(e)}`);
      },
    );
  }

  /** `given` is a final another engine wrote, which this ear only revises. */
  async function finish(ws: Socket, given?: string) {
    const u = ws.data;
    u.phase = "finishing"; // a partial still decoding finishes on its own and is dropped
    let text: string;
    try {
      text = given ?? (await engine.final(audio(u), u.hints));
    } catch (e) {
      return fail(ws, `final decode failed: ${String(e)}`);
    }
    if (u.phase !== "finishing") return;
    send(ws, { type: "final", text });
    if (u.revise && reviser && text.trim()) {
      // A revision that misses the deadline is dropped: the operator may already have tapped.
      const late = new Promise<null>((r) => setTimeout(() => r(null), REVISE_WITHIN_MS));
      // The model hears the session's words, as before the lexicon, and only the lexicon's that sound close to this take.
      const vocabulary = [...u.hints.filter((w) => u.session.has(w.term)), ...near(text, u.hints.filter((w) => !u.session.has(w.term)))];
      const revising = reviser.revise(text, { vocabulary, recent: u.context });
      void timings?.log.watch(u.practice ? "practice" : "real", text, revising);
      const revised = await Promise.race([revising, late]);
      if (u.phase !== "finishing") return;
      if (revised && revised !== text) {
        send(ws, { type: "revised", text: revised });
        try {
          if (!u.practice) lexicon?.corrected(text, revised);
        } catch (e) {
          console.error(`ear: could not note a correction: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
    u.phase = "closed";
    ws.close(1000);
  }

  function hear(ws: Socket, bytes: Uint8Array) {
    const u = ws.data;
    const chunk = append(u, bytes);
    const state = u.speech!.push(chunk);
    if (state !== "waiting" && u.speechFrom === null) u.speechFrom = Math.max(0, u.samples - chunk.length - samplesIn(SPEECH_LEAD_MS));
    const over = u.samples >= samplesIn(maxUtteranceMs) || (state === "waiting" && u.samples >= samplesIn(noSpeechMs));
    if (state === "ended" || over) void finish(ws);
    else maybePartial(ws);
  }

  /** One recording from the recorder page: multipart `id`, `text` and `audio` (16 kHz mono WAV). */
  async function record(req: Request): Promise<Response> {
    const reply = (status: number, body: object) => Response.json(body, { status, headers: CORS });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (req.method !== "POST") return reply(405, { error: "POST a recording" });
    if (!allowed(req)) return reply(401, { error: "unauthorized" });
    try {
      const form = await req.formData();
      const audio = form.get("audio");
      if (!(audio instanceof Blob)) return reply(400, { error: "no audio" });
      const wav = new Uint8Array(await audio.arrayBuffer());
      const text = String(form.get("text") ?? "");
      const name = saveRecording(corpusDir!, { id: String(form.get("id") ?? ""), text, wav, set: form.get("round") === "words" ? "words" : "operator" });
      return reply(200, { saved: name, ...(await teach(name, text.trim(), wav)) });
    } catch (e) {
      return reply(400, { error: e instanceof Error ? e.message : String(e) });
    }
  }

  /** What a saved recording taught the lexicon: the words it heard right and wrong, and how many are still guesses. */
  async function teach(name: string, text: string, wav: Uint8Array) {
    if (!lexicon) return {};
    try {
      const lesson = lexicon.heard(name, text, await engine.final(samplesOf(wav), []));
      const terms = (right: boolean) => [...new Map(lesson.mentions.filter((m) => m.right === right).map((m) => [keyOf(m.term), m.term])).values()];
      const wrong = terms(false);
      return { right: terms(true).filter((t) => !wrong.includes(t)), wrong, guessed: lesson.guessed };
    } catch (e) {
      console.error(`ear: could not learn from a recording: ${e instanceof Error ? e.message : String(e)}`);
      return {};
    }
  }

  /** The recorder's next round of the operator's own words. */
  function round(req: Request): Response {
    const reply = (status: number, body: object) => Response.json(body, { status, headers: { ...CORS, "cache-control": "no-store" } });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (!allowed(req)) return reply(401, { error: "unauthorized" });
    const shown = lexicon!.shown();
    return reply(200, { sentences: roundOf(shown, lexicon!.sentences()), guessed: guessed(shown.entries), words: shown.entries.length });
  }

  /** The operator's words: GET reads them, POST makes one change. */
  async function words(req: Request): Promise<Response> {
    const reply = (status: number, body: object) => Response.json(body, { status, headers: CORS });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (!allowed(req)) return reply(401, { error: "unauthorized" });
    if (req.method === "GET") return reply(200, lexicon!.shown());
    if (req.method !== "POST") return reply(405, { error: "GET or POST" });
    const change = decodeEdit(await req.json().catch(() => null));
    if (!change) return reply(400, { error: "not a change: {op: pin, unpin, remove, restore or add, term, aliases}" });
    return reply(200, lexicon!.edit(change));
  }

  /** The ear's models: read with GET, changed with PUT, both with the secret. */
  async function settingsRoute(req: Request, control: EarSettingsControl): Promise<Response> {
    const reply = (status: number, body: object) => Response.json(body, { status, headers: { ...CORS, "cache-control": "no-store" } });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (!allowed(req)) return reply(401, { error: "unauthorized" });
    if (req.method === "GET") return reply(200, control.get());
    if (req.method !== "PUT") return reply(405, { error: "GET or PUT" });
    try {
      return reply(200, control.put(await req.json()));
    } catch (e) {
      return reply(400, { error: e instanceof Error ? e.message : String(e) });
    }
  }

  /** How often the correction arrived in time, from every writer's counts. */
  function correctionsRoute(req: Request, dir: string): Response {
    const reply = (status: number, body: object) => Response.json(body, { status, headers: { ...CORS, "cache-control": "no-store" } });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (!allowed(req)) return reply(401, { error: "unauthorized" });
    if (req.method !== "GET") return reply(405, { error: "GET" });
    const now = Date.now();
    return reply(200, summarize(readTimings(dir, now), now));
  }

  return Bun.serve<Utterance>({
    hostname,
    port,
    fetch(req, server) {
      const who = caller(req.headers, trust);
      if (who.kind === "funnel") return funnelRefused();
      const fresh: Utterance = {
        operator: who.kind === "operator", phase: "awaiting-start", hints: [], session: new Set(), context: [], revise: false, practice: false, speech: null, chunks: [], samples: 0, carry: null,
        partialFrom: 0, speechFrom: null, decodingPartial: false, lastPartial: "", startTimer: null, spot: null,
      };
      if (server.upgrade(req, { data: fresh })) return undefined;
      const path = new URL(req.url).pathname;
      if (recordPage && req.method === "GET" && path.endsWith("/record")) return new Response(recordPage, { headers: { "content-type": "text/html; charset=utf-8" } });
      if (corpusDir && path.endsWith("/corpus")) return record(req);
      if (lexicon && path.endsWith("/lexicon")) return words(req);
      if (lexicon && corpusDir && path.endsWith("/round")) return round(req);
      if (settings && path.endsWith("/settings")) return settingsRoute(req, settings);
      if (timings && path.endsWith("/v1/corrections")) return correctionsRoute(req, timings.dir);
      if (path.endsWith("/whoami")) return who.kind === "operator" ? Response.json({ login: who.login }, { headers: CORS }) : Response.json({ error: "not the operator on the tailnet" }, { status: 401, headers: CORS });
      return new Response("t3ven ear: connect with a WebSocket\n");
    },
    websocket: {
      open(ws) {
        ws.data.startTimer = setTimeout(() => fail(ws, "no start message", 1008), START_TIMEOUT_MS);
      },
      message(ws, message) {
        const u = ws.data;
        if (typeof message !== "string") {
          if (u.phase === "listening") hear(ws, message);
          else if (u.phase === "spotting") spotHear(ws, message);
          else if (u.phase === "awaiting-start") fail(ws, "audio before start", 1008);
          return;
        }
        const m = decodeClientMessage(message);
        if (m?.type === "start" && u.phase === "awaiting-start") {
          clearTimeout(u.startTimer!);
          if (!u.operator && !authorized(m.secret)) return fail(ws, "unauthorized", CLOSE_UNAUTHORIZED);
          const hints = lexicon ? forTake(m.hints, lexicon.shown().entries, EAR_LIMITS) : asWords(m.hints);
          Object.assign(u, { phase: "listening", hints, session: new Set(m.hints), context: m.context, revise: m.revise, practice: m.practice === true, speech: engine.speechEnd() });
          if (m.wake) Object.assign(u, { phase: "spotting", revise: false, spot: spotter({ engine, phrases: m.wake.phrases }) });
          if (m.text !== undefined) void finish(ws, m.text);
        } else if (m?.type === "end") {
          // The ear may have ended the utterance itself a moment before the operator did.
          if (u.phase === "listening") void finish(ws);
          else if (u.phase === "spotting") fail(ws, "nothing named T-3PO yet", 1000);
          else if (u.phase === "awaiting-start") fail(ws, "end before start", 1008);
        } else fail(ws, `unexpected message in ${u.phase}`, 1008);
      },
      close(ws) {
        clearTimeout(ws.data.startTimer!);
        ws.data.phase = "closed";
      },
    },
  });
}
