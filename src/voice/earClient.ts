// A Transcriber backed by the ear service (ear/). Uses the global WebSocket, so it runs in the
// browser, in the Even app's webview and under bun.
import { CLOSE_UNAUTHORIZED, decodeServerMessage, REVISE_WITHIN_MS, type ClientMessage } from "./protocol.ts";
import { termOf, TranscriberError, type Corrector, type OpenOptions, type Pcm16, type Transcriber, type TranscriptionSession } from "./transcriber.ts";

export interface EarConfig {
  /** For example ws://127.0.0.1:8765 */
  url: string;
  /** A benchmark or a replay, not the operator speaking: the ear must learn nothing from it. */
  practice?: boolean;
  secret: string;
}

export function earTranscriber(config: EarConfig): Transcriber {
  return { open: (options = {}) => openSession(config, options) };
}

function openSession({ url, secret, practice }: EarConfig, { hints = [], context = [], revise = false, wake, onPartial, onFinal, onRevised, onError }: OpenOptions): TranscriptionSession {
  let resolve!: (r: { text: string }) => void;
  let reject!: (e: TranscriberError) => void;
  const result = new Promise<{ text: string }>((res, rej) => ((resolve = res), (reject = rej)));
  result.catch(() => {});

  // Frames pushed before the socket opens wait here, so the caller can push from the first
  // millisecond of the hold.
  const pending: Pcm16[] = [];
  let opened = false;
  let ended = false;
  let settled = false;
  /** The final arrived; the socket stays open only for a revision. */
  let finalSeen = false;
  let serverError: string | null = null;

  const ws = new WebSocket(url);
  ws.binaryType = "arraybuffer";
  const send = (m: ClientMessage) => ws.send(JSON.stringify(m));
  // The mic hands over plain Uint8Arrays; the DOM typing also admits SharedArrayBuffer views.
  const sendPcm = (pcm: Pcm16) => ws.send(pcm as Uint8Array<ArrayBuffer>);

  const fail = (error: TranscriberError) => {
    if (settled) return;
    settled = true;
    if (error.kind !== "cancelled") onError?.(error);
    reject(error);
    if (ws.readyState <= WebSocket.OPEN) ws.close(1000);
  };

  ws.onopen = () => {
    opened = true;
    send({ type: "start", secret, hints: hints.map(termOf), context: [...context], revise, ...(wake && { wake: { phrases: [...wake.phrases] } }), ...(practice && { practice }) });
    for (const pcm of pending.splice(0)) sendPcm(pcm);
    if (ended) send({ type: "end" });
  };
  ws.onmessage = (event) => {
    if (typeof event.data !== "string") return;
    const m = decodeServerMessage(event.data);
    if (!m) return;
    if (finalSeen) {
      if (m.type === "revised" && !settled) onRevised?.(m.text);
      if (!settled) ws.close(1000);
      settled = true;
      return;
    }
    if (settled) return;
    if (m.type === "woke") wake?.onWoke();
    else if (m.type === "partial") onPartial?.(m.text);
    else if (m.type === "error") serverError = m.text;
    else if (m.type === "final") {
      finalSeen = true;
      onFinal?.(m.text);
      resolve({ text: m.text });
      if (!revise) {
        settled = true;
        ws.close(1000);
      }
    }
  };
  ws.onclose = (event) => {
    if (finalSeen) return void (settled = true);
    if (event.code === CLOSE_UNAUTHORIZED) return fail(new TranscriberError("unauthorized", serverError ?? "the ear rejected the secret"));
    if (!opened) return fail(new TranscriberError("unreachable", `cannot reach the ear at ${url}`));
    fail(new TranscriberError("failed", serverError ?? `the ear closed the connection (${event.code})`));
  };

  return {
    push(pcm) {
      if (settled || ended || finalSeen) return;
      if (opened) sendPcm(pcm);
      else pending.push(pcm);
    },
    end() {
      if (!ended && !settled && !finalSeen) {
        ended = true;
        if (opened) send({ type: "end" });
      }
      return result;
    },
    cancel() {
      if (!finalSeen) return fail(new TranscriberError("cancelled", "cancelled"));
      settled = true;
      if (ws.readyState <= WebSocket.OPEN) ws.close(1000);
    },
  };
}

/**
 * The ear's correction for a final another engine wrote: the same pass, with the thread's last
 * lines, that the ear runs on its own finals. Null when the ear has no better text or fails.
 */
export function earCorrector({ url, secret, practice }: EarConfig): Corrector {
  return (text, { words, context }) =>
    new Promise((resolve) => {
      const ws = new WebSocket(url);
      let revised: string | null = null;
      // An ear older than text-only starts waits for audio that never comes.
      const late = setTimeout(() => ws.close(1000), REVISE_WITHIN_MS + 500);
      ws.onopen = () => ws.send(JSON.stringify({ type: "start", secret, hints: words.map(termOf), context: [...context], revise: true, text, ...(practice && { practice }) } satisfies ClientMessage));
      ws.onmessage = (event) => {
        const m = typeof event.data === "string" ? decodeServerMessage(event.data) : null;
        if (m?.type === "revised") revised = m.text;
      };
      ws.onclose = () => {
        clearTimeout(late);
        resolve(revised);
      };
    });
}
