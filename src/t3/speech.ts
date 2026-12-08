// A Transcriber backed by T3 Code's own speech-to-text: the `/ws/voice` socket and the cleanup
// request, both internal to T3 Code (packages/contracts/src/speech.ts at v0.1.15-nightly).
//
//   app -> T3  text   {"type":"start","options":SpeechTranscriptionOptions}
//   app -> T3  binary 16 kHz mono float32 PCM, at most 64,000 bytes a frame; each is answered
//   T3 -> app  text   {"type":"ready"} | {"type":"update","revision","text":{committed,tentative}|null}
//   app -> T3  text   {"type":"finish"}
//   T3 -> app  text   {"type":"finished","text"} then close 1000, or {"type":"error","message"} then close 1008
//
// T3 serves one stream at a time and refuses another with the same generic error as any failure.
// It has no end of speech: a take ends when the app says so, so this adapter ends it itself once
// the text has not changed for `silenceMs` of audio, as the ear does.
import { REVISE_WITHIN_MS } from "../voice/protocol.ts";
import { termOf, TranscriberError, type Corrector, type OpenOptions, type Pcm16, type Transcriber, type TranscriptionSession, type Word } from "../voice/transcriber.ts";

export interface T3SpeechConfig {
  origin: string;
  token: string;
  /** Corrects the final for sessions that ask for it: T3's cleanup or the ear's. */
  correct?: Corrector | null;
  /** End the take once the text has not changed for this much audio. */
  silenceMs?: number;
  /** End a take in which nothing was heard after this much audio. */
  noSpeechMs?: number;
  /** End any take at this length. */
  maxMs?: number;
}

/** T3's limits on what travels with a take (SpeechCustomWords, speechHints). */
export const T3_SPEECH_LIMITS = { words: 100, hints: 8, aliases: 8, length: 50 } as const;

export interface SpeechWord {
  term: string;
  aliases: string[];
}

export interface SpeechOptions {
  speechLanguage: "auto";
  speechTranslateToEnglish: false;
  speechCustomWords: SpeechWord[];
  speechHints: string[];
  speechRemoveFillerWords: true;
  speechSilenceFiltering: true;
}

/** A file name: T3 snaps plain words onto it without hearing the extension ("start" to "start.ts"). */
const FILE = /\.[A-Za-z0-9]{1,5}$/;

/**
 * The session's words, most useful first, as T3 takes them. Every spelling must be unique
 * ignoring case or T3 refuses the whole take, so a later duplicate is dropped. File names are
 * left out: on bob they cost 0.5 WER points on real speech and fixed no name (docs/EAR.md). The
 * first eight terms also go as hints, which bias recognition on models that take a vocabulary.
 */
export function speechOptions(words: readonly Word[]): SpeechOptions {
  const seen = new Set<string>();
  const fresh = (s: string) => {
    const key = s.normalize("NFC").toLocaleLowerCase();
    if (!s || s.length > T3_SPEECH_LIMITS.length || seen.has(key)) return false;
    seen.add(key);
    return true;
  };
  const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
  const custom: SpeechWord[] = [];
  for (const word of words) {
    if (custom.length === T3_SPEECH_LIMITS.words) break;
    const term = tidy(termOf(word));
    if (FILE.test(term) || !fresh(term)) continue;
    const aliases = typeof word === "string" ? [] : word.aliases.map(tidy).filter(fresh).slice(0, T3_SPEECH_LIMITS.aliases);
    custom.push({ term, aliases });
  }
  return {
    speechLanguage: "auto",
    speechTranslateToEnglish: false,
    speechCustomWords: custom,
    speechHints: custom.slice(0, T3_SPEECH_LIMITS.hints).map((w) => w.term),
    speechRemoveFillerWords: true,
    speechSilenceFiltering: true,
  };
}

/** The mic's 16-bit samples as T3's float32 bytes. */
export function float32Of(pcm: Pcm16): Uint8Array<ArrayBuffer> {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength - (pcm.byteLength % 2));
  const out = new Float32Array(view.byteLength / 2);
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 32768;
  return new Uint8Array(out.buffer);
}

/** T3 takes at most one second of float32 audio a frame. */
const MAX_FRAME_BYTES = 64_000;
const SAMPLE_RATE = 16_000;
const msOf = (floatBytes: number) => (floatBytes / 4 / SAMPLE_RATE) * 1000;

async function mediaTicket(origin: string, token: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`${origin}/api/auth/websocket-ticket/media`, { method: "POST", headers: { authorization: `Bearer ${token}` } });
  } catch {
    throw new TranscriberError("unreachable", `cannot reach T3 at ${origin}`);
  }
  if (res.status === 401 || res.status === 403) throw new TranscriberError("unauthorized", "T3 refused the session");
  if (!res.ok) throw new TranscriberError("failed", `T3 gave no speech ticket (${res.status})`);
  const body = (await res.json().catch(() => null)) as { ticket?: unknown } | null;
  if (typeof body?.ticket !== "string") throw new TranscriberError("failed", "T3 gave no speech ticket");
  return body.ticket;
}

type Event = { type: "ready" } | { type: "update"; text: string | null } | { type: "finished"; text: string } | { type: "error"; message: string };

function decodeEvent(raw: string): Event | null {
  try {
    const m = JSON.parse(raw) as Record<string, unknown>;
    if (m.type === "ready") return { type: "ready" };
    if (m.type === "finished" && typeof m.text === "string") return { type: "finished", text: m.text };
    if (m.type === "error") return { type: "error", message: typeof m.message === "string" ? m.message : "T3 speech failed" };
    if (m.type === "update") {
      const t = m.text as { committed?: unknown; tentative?: unknown } | null;
      const joined = t && typeof t.committed === "string" && typeof t.tentative === "string" ? `${t.committed} ${t.tentative}`.replace(/\s+/g, " ").trim() : null;
      return { type: "update", text: joined };
    }
  } catch {}
  return null;
}

export function t3Transcriber(config: T3SpeechConfig): Transcriber {
  return { open: (options = {}) => openSession(config, options) };
}

function openSession(
  { origin, token, correct = null, silenceMs = 2000, noSpeechMs = 8000, maxMs = 60_000 }: T3SpeechConfig,
  { hints = [], context = [], revise = false, onPartial, onFinal, onRevised, onError }: OpenOptions,
): TranscriptionSession {
  let resolve!: (r: { text: string }) => void;
  let reject!: (e: TranscriberError) => void;
  const result = new Promise<{ text: string }>((res, rej) => ((resolve = res), (reject = rej)));
  result.catch(() => {});

  let ws: WebSocket | null = null;
  const pending: Uint8Array<ArrayBuffer>[] = [];
  let ended = false;
  let settled = false;
  let finalSeen = false;
  let dropRevision = false;
  let serverError: string | null = null;
  /** Bytes sent and not yet answered, oldest first, so each update knows how much audio it covers. */
  const inFlight: number[] = [];
  let heardMs = 0;
  let text = "";
  let changedAtMs = 0;

  const close = () => {
    if (ws && ws.readyState <= WebSocket.OPEN) ws.close(1000);
  };
  const fail = (error: TranscriberError) => {
    if (settled) return;
    settled = true;
    if (error.kind !== "cancelled") onError?.(error);
    reject(error);
    close();
  };
  const sendAudio = (bytes: Uint8Array<ArrayBuffer>) => {
    for (let at = 0; at < bytes.byteLength; at += MAX_FRAME_BYTES) {
      const frame = bytes.subarray(at, at + MAX_FRAME_BYTES);
      inFlight.push(frame.byteLength);
      ws!.send(frame);
    }
  };
  const finish = () => {
    if (ended || settled) return;
    ended = true;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "finish" }));
  };
  const opened = () => ws?.readyState === WebSocket.OPEN;

  const final = (said: string) => {
    finalSeen = true;
    settled = true;
    onFinal?.(said);
    resolve({ text: said });
    if (!revise || !correct || !said.trim()) return;
    const late = new Promise<null>((r) => setTimeout(() => r(null), REVISE_WITHIN_MS));
    void Promise.race([correct(said, { words: hints, context }).catch(() => null), late]).then((better) => {
      if (better && better !== said && !dropRevision) onRevised?.(better);
    });
  };

  void mediaTicket(origin, token).then(
    (ticket) => {
      if (settled) return;
      const url = new URL(origin);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      url.pathname = "/ws/voice";
      url.search = `wsTicket=${encodeURIComponent(ticket)}`;
      const socket = new WebSocket(url.toString());
      ws = socket;
      socket.binaryType = "arraybuffer";
      let open = false;
      socket.onopen = () => {
        open = true;
        socket.send(JSON.stringify({ type: "start", options: speechOptions(hints) }));
        for (const bytes of pending.splice(0)) sendAudio(bytes);
        if (ended) socket.send(JSON.stringify({ type: "finish" }));
      };
      socket.onmessage = (event) => {
        if (settled || typeof event.data !== "string") return;
        const m = decodeEvent(event.data);
        if (!m) return;
        if (m.type === "error") serverError = m.message;
        else if (m.type === "finished") {
          final(m.text);
          close();
        } else if (m.type === "update") {
          heardMs += msOf(inFlight.shift() ?? 0);
          if (m.text !== null && m.text !== text) {
            text = m.text;
            changedAtMs = heardMs;
            onPartial?.(text);
          }
          const quiet = text ? heardMs - changedAtMs >= silenceMs : heardMs >= noSpeechMs;
          if (quiet || heardMs >= maxMs) finish();
        }
      };
      socket.onclose = (event) => {
        if (settled) return;
        if (!open) return fail(new TranscriberError("unreachable", `cannot reach T3's speech at ${origin}`));
        fail(new TranscriberError("failed", serverError ?? `T3 closed the speech socket (${event.code})`));
      };
    },
    (e: unknown) => fail(e instanceof TranscriberError ? e : new TranscriberError("failed", String(e))),
  );

  return {
    push(pcm) {
      if (settled || ended) return;
      const bytes = float32Of(pcm);
      if (opened()) sendAudio(bytes);
      else pending.push(bytes);
    },
    end() {
      finish();
      return result;
    },
    cancel() {
      if (finalSeen) return void (dropRevision = true);
      fail(new TranscriberError("cancelled", "cancelled"));
    },
  };
}

/**
 * T3's cleanup: the language model T3's settings choose rewrites the final under T3's default
 * prompt. The thread's last lines go as the draft the words land after, which T3 reads for
 * names and terms and never copies.
 */
export function t3Cleanup({ origin, token }: { origin: string; token: string }): Corrector {
  return async (text, { words, context }) => {
    const before = context.join("\n");
    const res = await fetch(`${origin}/api/voice/post-process`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        options: { speechCustomWords: speechOptions(words).speechCustomWords, speechPostProcessingPrompt: { mode: "default", customInstructions: "" } },
        transcript: text,
        draft: { text: before, selection: { start: before.length, end: before.length } },
      }),
    });
    if (!res.ok) return null;
    const body = (await res.json().catch(() => null)) as { text?: unknown } | null;
    return typeof body?.text === "string" && body.text.trim() ? body.text.trim() : null;
  };
}
