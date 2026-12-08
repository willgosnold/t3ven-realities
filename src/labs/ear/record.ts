// The recorder: the operator reads sentences into the phone, one at a time, and each goes to the
// ear as a 16 kHz mono WAV with its text (ear/corpus.ts). Two rounds: the starter sentences in
// ./sentences.ts, which scripts/ear-bench.ts scores engines on, and "Your words", sentences the ear
// builds from the operator's own lexicon (ear/round.ts). Each recording teaches the lexicon as it
// lands, and the end of a "Your words" round says what it bought. The round's sentences hold the
// operator's real words, so the page keeps them in memory only, never in browser storage.
//
// The ear serves this page itself at https://<ear>/record, so the upload goes to ./corpus beside
// it. Opened elsewhere (labs/ear-record.html under vite), it uploads to ?ear=<ear http url>, else
// to VITE_EAR_URL. Over the tailnet the ear knows the operator (GET ./whoami) and needs no secret;
// elsewhere it comes from #secret=..., the field on the page, or this browser's memory of it.
import { SENTENCES } from "./sentences.ts";

const RATE = 16000;
/** Browser storage keys: what the operator pasted, and the next starter sentence to record. */
const KEY = { pass: "t3ven-ear-recorder-pass", next: "t3ven-ear-recorder-next" };

type RoundName = "operator" | "words";
interface Line {
  id: string;
  text: string;
}
/** What the ear says one recording taught: the operator's words it heard right and wrong. */
interface Lesson {
  right?: string[];
  wrong?: string[];
  guessed?: number;
}

const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
};

function earBase(): URL {
  const param = new URLSearchParams(location.search).get("ear");
  const env = import.meta.env?.DEV ? (import.meta.env.VITE_EAR_URL as string | undefined) : undefined;
  const given = param ?? (location.pathname.endsWith("/record") ? null : env);
  return given ? new URL(`${given.replace(/^ws/, "http").replace(/\/?$/, "/")}`) : new URL(".", location.href);
}

/** 16-bit mono WAV bytes. */
function wav(samples: Float32Array): Uint8Array {
  const out = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(out.buffer);
  const tag = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  tag(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  tag(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true);
  v.setUint32(28, RATE * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, "data");
  v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(s * 32767))), true));
  return out;
}

/** Averages blocks of input samples down to 16 kHz, for a browser that will not open a 16 kHz context. */
function downsample(input: Float32Array, rate: number): Float32Array {
  if (rate === RATE) return input;
  const step = rate / RATE;
  const out = new Float32Array(Math.floor(input.length / step));
  for (let i = 0; i < out.length; i++) {
    const from = Math.floor(i * step), to = Math.max(from + 1, Math.floor((i + 1) * step));
    let sum = 0;
    for (let j = from; j < to; j++) sum += input[j] ?? 0;
    out[i] = sum / (to - from);
  }
  return out;
}

const TAP = `registerProcessor("tap", class extends AudioWorkletProcessor {
  process(inputs) { const c = inputs[0] && inputs[0][0]; if (c) this.port.postMessage(c.slice(0)); return true; }
});`;

/** The phone mic, open for the whole session so each sentence starts at once. */
async function openMic(): Promise<{ start(): void; stop(): Float32Array }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
  let ctx: AudioContext;
  try {
    ctx = new AudioContext({ sampleRate: RATE });
  } catch {
    ctx = new AudioContext();
  }
  await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([TAP], { type: "text/javascript" })));
  const node = new AudioWorkletNode(ctx, "tap");
  ctx.createMediaStreamSource(stream).connect(node);
  let chunks: Float32Array[] | null = null;
  node.port.onmessage = (e: MessageEvent<Float32Array>) => chunks?.push(e.data);
  return {
    start() {
      void ctx.resume();
      chunks = [];
    },
    stop() {
      const all = new Float32Array((chunks ?? []).reduce((n, c) => n + c.length, 0));
      let at = 0;
      for (const c of chunks ?? []) all.set(c, (at += c.length) - c.length);
      chunks = null;
      return downsample(all, ctx.sampleRate);
    },
  };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, string | boolean> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}

function main() {
  document.title = "Ear recorder";
  const style = el("style", {
    textContent: `
:root { --bg: #fff; --fg: #111; --muted: #666; --accent: #0a7d3b; --rec: #c62828; --line: #ddd; }
@media (prefers-color-scheme: dark) { :root { --bg: #111; --fg: #eee; --muted: #999; --accent: #4caf50; --rec: #ef5350; --line: #333; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 18px/1.4 system-ui, sans-serif; }
main { max-width: 640px; margin: 0 auto; padding: 16px; display: flex; flex-direction: column; gap: 16px; min-height: 100vh; }
h1 { font-size: 18px; margin: 0; }
.muted { color: var(--muted); font-size: 15px; }
.sentence { font-size: 26px; line-height: 1.35; font-weight: 600; min-height: 5.5em; overflow-wrap: anywhere; }
.summary { font-size: 20px; line-height: 1.45; min-height: 5.5em; }
.summary p { margin: 0 0 8px; }
.summary b { font-size: 28px; }
button { font: inherit; border-radius: 12px; border: 1px solid var(--line); background: transparent; color: var(--fg); padding: 12px 16px; }
.big { width: 100%; padding: 28px 16px; font-size: 22px; font-weight: 600; background: var(--accent); color: #fff; border: 0; }
.big.recording { background: var(--rec); }
.row { display: flex; gap: 8px; }
.row button { flex: 1; }
.rounds button[aria-pressed="true"] { border-color: var(--accent); color: var(--accent); font-weight: 600; }
input { font: inherit; width: 100%; padding: 12px; border-radius: 12px; border: 1px solid var(--line); background: transparent; color: var(--fg); }
`,
  });
  const secretFromHash = new URLSearchParams(location.hash.slice(1)).get("secret");
  if (secretFromHash) {
    store.set(KEY.pass, secretFromHash);
    history.replaceState(null, "", location.pathname + location.search);
  }
  let secret = store.get(KEY.pass) ?? "";
  /** The operator's login when the ear vouched for them over the tailnet. */
  let login: string | null = null;
  let round: RoundName = new URLSearchParams(location.search).get("round") === "words" ? "words" : "operator";
  /** The round's sentences: the starter set, or the operator's words once the ear sends them (null while it has not). */
  let lines: readonly Line[] | null = SENTENCES;
  let index = 0;
  /** What this "Your words" round taught, by word: heard right, heard wrong. */
  let taught = new Map<string, { right: boolean; wrong: boolean }>();
  let guessed: number | null = null;
  /** How many words the ear listens for, so an empty round can say why it is empty. */
  let listening = 0;
  let note = "";
  let mic: Awaited<ReturnType<typeof openMic>> | null = null;
  let recording = false;

  const progress = el("div", { className: "muted" });
  const sentence = el("div", { className: "sentence" });
  const big = el("button", { className: "big" });
  const status = el("div", { className: "muted" });
  const back = el("button", { textContent: "Back" });
  const skip = el("button", { textContent: "Skip" });
  const starterTab = el("button", { textContent: "Starter sentences" });
  const wordsTab = el("button", { textContent: "Your words" });
  const secretInput = el("input", { type: "password", placeholder: "Ear secret", autocomplete: "off", value: secret });
  const secretRow = el("div", {}, secretInput);
  const auth = (): Record<string, string> => (secret ? { authorization: `Bearer ${secret}` } : {});

  /** What the round bought, in counts: words confirmed fine, mishearings learned, words still guessed. */
  function summary(): HTMLElement {
    const learned = [...taught.values()].filter((t) => t.wrong).length;
    const fine = taught.size - learned;
    const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
    return el(
      "div",
      { className: "summary" },
      el("p", {}, el("b", { textContent: String(fine) }), ` ${fine === 1 ? "word" : "words"} confirmed fine in your voice.`),
      el("p", {}, el("b", { textContent: String(learned) }), ` real ${learned === 1 ? "mishearing" : "mishearings"} learned.`),
      el("p", { className: "muted" }, guessed === null ? "" : `${plural(guessed, "word is", "words are")} still only guessed from synthetic voices.`),
    );
  }

  function render() {
    starterTab.setAttribute("aria-pressed", String(round === "operator"));
    wordsTab.setAttribute("aria-pressed", String(round === "words"));
    const total = lines?.length ?? 0;
    const done = lines !== null && index >= total;
    if (lines === null) progress.textContent = note || "Asking the ear for your words...";
    else if (round === "words" && !total) progress.textContent = listening ? "Nothing left to record: your voice has got every one of your words right." : "No words to record yet. The lexicon builds on bob each night.";
    else if (done) progress.textContent = round === "words" ? `Round done: ${total} sentences of your words.` : `All ${total} recorded. Thank you.`;
    else progress.textContent = `Sentence ${index + 1} of ${total}. ${round === "words" ? "Your own words." : "Say it the way you would to T3."}`;
    const showSummary = round === "words" && done && total > 0;
    sentence.replaceChildren(showSummary ? summary() : (lines?.[index]?.text ?? ""));
    big.hidden = lines === null || (round === "words" && !total);
    big.textContent = done ? (round === "words" ? "Next round" : "Start over") : recording ? "Tap when done" : "Tap to record";
    big.classList.toggle("recording", recording);
    secretRow.hidden = (Boolean(secret) || login !== null) && !status.dataset.bad;
  }

  async function loadWords() {
    secret = secretInput.value.trim() || secret;
    lines = null;
    note = "";
    index = 0;
    taught = new Map();
    render();
    try {
      const res = await fetch(new URL("round", earBase()), { headers: auth() });
      const body = (await res.json().catch(() => ({}))) as { sentences?: Line[]; guessed?: number; words?: number; error?: string };
      if (!res.ok) throw new Error(res.status === 401 ? "paste the ear secret first" : (body.error ?? `HTTP ${res.status}`));
      lines = (body.sentences ?? []).filter((l) => typeof l?.id === "string" && typeof l?.text === "string");
      guessed = typeof body.guessed === "number" ? body.guessed : null;
      listening = typeof body.words === "number" ? body.words : 0;
    } catch (e) {
      note = `Could not get your words: ${e instanceof Error ? e.message : String(e)}`;
      status.dataset.bad = "1";
    }
    render();
  }

  function choose(r: RoundName) {
    if (recording || (r === round && lines !== null)) return;
    round = r;
    status.textContent = "";
    if (r === "operator") {
      lines = SENTENCES;
      index = Math.min(Number(store.get(KEY.next) ?? 0) || 0, SENTENCES.length);
      render();
    } else void loadWords();
  }

  function move(to: number) {
    index = Math.max(0, Math.min(lines?.length ?? 0, to));
    if (round === "operator") store.set(KEY.next, String(index));
    render();
  }

  async function upload(line: Line, name: RoundName, samples: Float32Array): Promise<Lesson> {
    const form = new FormData();
    form.append("id", line.id);
    form.append("text", line.text);
    form.append("round", name);
    form.append("audio", new Blob([wav(samples) as Uint8Array<ArrayBuffer>], { type: "audio/wav" }), `${line.id}.wav`);
    const res = await fetch(new URL("corpus", earBase()), { method: "POST", headers: auth(), body: form });
    const body = (await res.json().catch(() => ({}))) as Lesson & { error?: string };
    if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
    return body;
  }

  big.onclick = async () => {
    if (!lines) return;
    if (index >= lines.length) return round === "words" ? void loadWords() : move(0);
    secret = secretInput.value.trim();
    if (!secret && login === null) {
      status.textContent = "Paste the ear secret first.";
      return render();
    }
    store.set(KEY.pass, secret);
    try {
      mic ??= await openMic();
    } catch (e) {
      status.textContent = `No microphone: ${e instanceof Error ? e.message : String(e)}`;
      return;
    }
    if (!recording) {
      recording = true;
      mic.start();
      status.textContent = "Recording...";
      return render();
    }
    recording = false;
    const at = index, name = round, line = lines[at]!;
    const samples = mic.stop();
    status.textContent = "Saving...";
    move(at + 1);
    upload(line, name, samples).then(
      (lesson) => {
        delete status.dataset.bad;
        if (name === "words" && round === "words") {
          for (const t of lesson.right ?? []) taught.set(t, { right: true, wrong: taught.get(t)?.wrong ?? false });
          for (const t of lesson.wrong ?? []) taught.set(t, { right: taught.get(t)?.right ?? false, wrong: true });
          if (typeof lesson.guessed === "number") guessed = lesson.guessed;
        }
        status.textContent = `Saved sentence ${at + 1} (${(samples.length / RATE).toFixed(1)} s).`;
        render();
      },
      (e: unknown) => {
        if (round === name) move(at);
        status.dataset.bad = "1";
        status.textContent = `Not saved: ${e instanceof Error ? e.message : String(e)}. Tap to record it again.`;
        render();
      },
    );
  };
  back.onclick = () => !recording && move(index - 1);
  skip.onclick = () => !recording && move(index + 1);
  starterTab.onclick = () => choose("operator");
  wordsTab.onclick = () => choose("words");

  document.body.replaceChildren(
    style,
    el("main", {}, el("h1", { textContent: "Ear recorder" }), el("div", { className: "row rounds" }, starterTab, wordsTab), progress, secretRow, sentence, big, el("div", { className: "row" }, back, skip), status),
  );
  const ready = fetch(new URL("whoami", earBase()))
    .then((r) => (r.ok ? (r.json() as Promise<{ login?: unknown }>) : null))
    .then((v) => {
      if (typeof v?.login !== "string") return;
      login = v.login;
      if (!status.textContent) status.textContent = `Connected over your tailnet as ${login}`;
    })
    .catch(() => {});
  if (round === "words") {
    lines = null;
    render();
    void ready.then(loadWords);
  } else {
    index = Math.min(Number(store.get(KEY.next) ?? 0) || 0, SENTENCES.length);
    render();
  }
}

main();
