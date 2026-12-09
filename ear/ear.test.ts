// The ear service and the app's client, end to end over a real socket, with a fake engine whose
// text says how much audio it decoded. Its speech detector hears any non-zero frame as speech and
// ends the utterance after three silent frames.
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { earCorrector, earTranscriber } from "../src/voice/earClient.ts";
import { TranscriberError } from "../src/voice/transcriber.ts";
import { REVISE_WITHIN_MS } from "../src/voice/protocol.ts";
import { lexiconFiles, lexiconStore } from "./lexicon.ts";
import { parseEnglish } from "./english.ts";
import type { Shown } from "../src/voice/lexicon.ts";
import { switchableReviser, type Reviser } from "./revise.ts";
import { earSettings } from "./settings.ts";
import { readEarSettings, writeEarSettings } from "../src/voice/earSettings.ts";
import { serveEar, type EarOptions, type Engine, type SpeechState } from "./serve.ts";
import { timingLog } from "./corrections.ts";
import { readCorrectionStats } from "../src/voice/corrections.ts";

const SECRET = "test-secret";
const FRAME_BYTES = 3200; // 100 ms

let servers: { stop(force?: boolean): unknown }[] = [];
afterEach(() => {
  for (const s of servers) s.stop(true);
  servers = [];
});

function speechEnd() {
  let heard = false;
  let quiet = 0;
  return {
    push(samples: Float32Array): SpeechState {
      const silent = samples.every((v) => v === 0);
      quiet = silent ? quiet + 1 : 0;
      heard ||= !silent;
      return !heard ? "waiting" : quiet >= 3 ? "ended" : "speaking";
    },
  };
}

function start(engine: Partial<Engine> = {}, options: Partial<EarOptions> = {}) {
  const calls = { final: 0 };
  const server = serveEar({
    hostname: "127.0.0.1",
    port: 0,
    secret: SECRET,
    partialEveryMs: 100,
    ...options,
    engine: {
      partial: engine.partial ?? (async (s) => `heard ${s.length / 1600} frames`),
      final: async (s, hints) => {
        calls.final++;
        return engine.final ? engine.final(s, hints) : `final ${s.length / 1600} frames`;
      },
      speechEnd,
    },
  });
  servers.push(server);
  return { url: `ws://127.0.0.1:${server.port}`, calls };
}

const silence = () => new Uint8Array(FRAME_BYTES);
const frame = (value = 1000) => {
  const bytes = new Uint8Array(FRAME_BYTES);
  new DataView(bytes.buffer).setInt16(0, value, true);
  return bytes;
};
const tick = () => new Promise((r) => setTimeout(r, 20));
const rejection = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e as TranscriberError);

test("partials arrive while audio streams, and the final covers every frame pushed", async () => {
  const { url } = start();
  const partials: string[] = [];
  const session = earTranscriber({ url, secret: SECRET }).open({ onPartial: (t) => partials.push(t) });
  for (let i = 0; i < 5; i++) {
    session.push(frame());
    await tick();
  }
  expect(partials.length).toBeGreaterThan(0);
  expect(partials.at(-1)).toMatch(/^heard \d frames$/);
  expect(await session.end()).toEqual({ text: "final 5 frames" });
});

test("partials wait for speech and start just before it, and the final keeps the silence", async () => {
  const { url } = start();
  const partials: string[] = [];
  const session = earTranscriber({ url, secret: SECRET }).open({ onPartial: (t) => partials.push(t) });
  for (let i = 0; i < 20; i++) {
    session.push(silence());
    await tick();
  }
  expect(partials).toEqual([]);
  for (let i = 0; i < 5; i++) {
    session.push(frame());
    await tick();
  }
  expect(partials.at(-1)).toBe("heard 13 frames");
  expect(await session.end()).toEqual({ text: "final 25 frames" });
});

test("frames pushed before the socket opens are not lost", async () => {
  const { url } = start();
  const session = earTranscriber({ url, secret: SECRET }).open();
  for (let i = 0; i < 3; i++) session.push(frame());
  expect(await session.end()).toEqual({ text: "final 3 frames" });
});

test("a frame split across messages mid-sample decodes to the same audio", async () => {
  let got: Float32Array | null = null;
  const { url } = start({ final: async (s) => ((got = s), "ok") });
  const session = earTranscriber({ url, secret: SECRET }).open();
  const whole = frame(-12345);
  session.push(whole.subarray(0, 1));
  session.push(whole.subarray(1));
  await session.end();
  expect(got!.length).toBe(1600);
  expect(got![0]).toBeCloseTo(-12345 / 32768, 6);
});

test("a wrong secret rejects as unauthorized and reports it at once", async () => {
  const { url, calls } = start();
  const errors: TranscriberError[] = [];
  const session = earTranscriber({ url, secret: "wrong" }).open({ onError: (e) => errors.push(e) });
  session.push(frame());
  const error = await rejection(session.end());
  expect(error?.kind).toBe("unauthorized");
  expect(errors.map((e) => e.kind)).toEqual(["unauthorized"]);
  expect(calls.final).toBe(0);
});

test("an ear that is not running rejects as unreachable", async () => {
  const { url } = start();
  servers.pop()!.stop(true);
  const error = await rejection(earTranscriber({ url, secret: SECRET }).open().end());
  expect(error?.kind).toBe("unreachable");
});

test("cancel drops the utterance: end rejects and the ear never decodes a final", async () => {
  const { url, calls } = start();
  const session = earTranscriber({ url, secret: SECRET }).open();
  session.push(frame());
  await tick();
  session.cancel();
  const error = await rejection(session.end());
  expect(error?.kind).toBe("cancelled");
  await tick();
  expect(calls.final).toBe(0);
});

test("an engine failure reaches the caller as failed, with the reason", async () => {
  const { url } = start({ final: async () => Promise.reject(new Error("model exploded")) });
  const session = earTranscriber({ url, secret: SECRET }).open();
  session.push(frame());
  const error = await rejection(session.end());
  expect(error?.kind).toBe("failed");
  expect(error?.message).toContain("model exploded");
});

test("the ear ends the utterance by itself after speech and then silence", async () => {
  const { url } = start();
  const finals: string[] = [];
  const session = earTranscriber({ url, secret: SECRET }).open({ onFinal: (t) => finals.push(t) });
  for (const f of [frame(), frame(), silence(), silence(), silence(), silence(), silence()]) {
    session.push(f);
    await tick();
  }
  expect(finals).toEqual(["final 5 frames"]);
  expect(await session.end()).toEqual({ text: "final 5 frames" });
});

test("an utterance stops at the length cap, and nobody speaking ends it early", async () => {
  const capped = start({}, { maxUtteranceMs: 400 });
  const talker = earTranscriber({ url: capped.url, secret: SECRET }).open();
  for (let i = 0; i < 8; i++) talker.push(frame());
  expect(await talker.end()).toEqual({ text: "final 4 frames" });

  const quiet = start({}, { noSpeechMs: 300 });
  const finals: string[] = [];
  const mute = earTranscriber({ url: quiet.url, secret: SECRET }).open({ onFinal: (t) => finals.push(t) });
  for (let i = 0; i < 5; i++) {
    mute.push(silence());
    await tick();
  }
  expect(finals).toEqual(["final 3 frames"]);
});

test("hints reach the engine", async () => {
  const { url } = start({ final: async (_, hints) => hints.map((h) => h.term).join("|") });
  const session = earTranscriber({ url, secret: SECRET }).open({ hints: ["T-3PO", "worktree"] });
  session.push(frame());
  expect(await session.end()).toEqual({ text: "T-3PO|worktree" });
});

test("the ear answers under a path prefix, as behind Tailscale Serve --set-path /ear", async () => {
  const { url } = start();
  const session = earTranscriber({ url: `${url}/ear`, secret: SECRET }).open();
  session.push(frame());
  expect(await session.end()).toEqual({ text: "final 1 frames" });
});

test("the recorder page uploads a recording with its text, and only with the secret", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ear-corpus-"));
  const { url } = start({}, { corpusDir: dir, recordPage: "<p>recorder</p>" });
  const http = url.replace("ws:", "http:");
  const pcm = new Uint8Array(32000); // one second of silence
  const wav = new Uint8Array([...new TextEncoder().encode("RIFF"), 0, 0, 0, 0, ...new TextEncoder().encode("WAVEfmt "), 16, 0, 0, 0, 1, 0, 1, 0, 0x80, 0x3e, 0, 0, 0, 0x7d, 0, 0, 2, 0, 16, 0, ...new TextEncoder().encode("data"), 0, 0x7d, 0, 0, ...pcm]);
  const post = (secret: string) => {
    const form = new FormData();
    form.append("id", "open-earclient");
    form.append("text", "Open earClient.ts and check how it reconnects.");
    form.append("audio", new Blob([wav]), "a.wav");
    return fetch(`${http}/ear/corpus`, { method: "POST", headers: { authorization: `Bearer ${secret}` }, body: form });
  };

  expect((await fetch(`${http}/ear/record`)).headers.get("content-type")).toStartWith("text/html");
  expect((await post("wrong")).status).toBe(401);
  expect(readdirSync(dir)).toEqual([]);
  expect((await post(SECRET)).status).toBe(200);
  const files = readdirSync(dir).sort();
  expect(files.map((f) => f.replace(/^\d+-/, ""))).toEqual(["open-earclient.json", "open-earclient.wav"]);
  expect(JSON.parse(readFileSync(join(dir, files[0]!), "utf8"))).toMatchObject({ text: "Open earClient.ts and check how it reconnects.", set: "operator", seconds: 1 });
  expect(statSync(join(dir, files[1]!)).mode & 0o777).toBe(0o600);
  rmSync(dir, { recursive: true });
});

test("a recording teaches the lexicon as it lands, and the next round is made of the words still to hear", async () => {
  const corpus = mkdtempSync(join(tmpdir(), "ear-corpus-"));
  const dir = mkdtempSync(join(tmpdir(), "ear-lexicon-"));
  const entry = (term: string, aliases: string[], right = 0) => ({ term, aliases, sources: ["messages"], said: 3, lastSeen: "2026-12-01", heard: { right, of: 5 }, corrected: 0, pinned: false });
  writeFileSync(lexiconFiles(dir).lexicon, JSON.stringify({ builtAt: "2026-12-08T00:00:00.000Z", entries: [entry("Tailscale", ["tail scale"]), entry("kubelet", ["cube lit"]), entry("Supabase", ["super base"])], fine: [entry("Redis", [], 5)] }));
  const decoded: number[] = [];
  const { url } = start(
    { final: async (_, hints) => (decoded.push(hints.length), "Restart Tailscale, then check cube light and red is.") },
    { corpusDir: corpus, lexicon: lexiconStore(dir, { english: parseEnglish("the\nand\nthen\nis\nred\n") }) },
  );
  const http = url.replace("ws:", "http:");
  const form = new FormData();
  form.append("id", "words-1");
  form.append("round", "words");
  form.append("text", "Restart Tailscale, then check kubelet and Redis.");
  form.append("audio", new Blob([wavOf(16000)]), "a.wav");
  const res = await fetch(`${http}/ear/corpus`, { method: "POST", headers: { authorization: `Bearer ${SECRET}` }, body: form });
  expect(await res.json()).toMatchObject({ right: ["Tailscale"], wrong: ["kubelet", "Redis"], guessed: 1 });
  expect(decoded).toEqual([0]);

  const shown = (await (await fetch(`${http}/ear/lexicon`, { headers: { authorization: `Bearer ${SECRET}` } })).json()) as Shown;
  expect(shown.entries.map((e) => [e.term, e.aliases, e.voice])).toEqual([
    ["kubelet", ["cube light"], { right: 0, of: 1, heard: ["cube light"] }],
    ["Redis", [], { right: 0, of: 1, heard: ["red is"] }],
    ["Supabase", ["super base"], null],
  ]);
  expect(shown.confirmed.map((e) => [e.term, e.voice])).toEqual([["Tailscale", { right: 1, of: 1, heard: [] }]]);
  expect(statSync(lexiconFiles(dir).voice).mode & 0o777).toBe(0o600);
  const saved = readdirSync(corpus).find((f) => f.endsWith(".json"))!;
  expect(JSON.parse(readFileSync(join(corpus, saved), "utf8"))).toMatchObject({ set: "words" });

  expect((await fetch(`${http}/ear/round`)).status).toBe(401);
  writeFileSync(lexiconFiles(dir).sentences, JSON.stringify({ sentences: { supabase: "Can you move the auth tables over to Supabase before Friday?" } }));
  const round = (await (await fetch(`${http}/ear/round`, { headers: { authorization: `Bearer ${SECRET}` } })).json()) as { sentences: { text: string; terms: string[] }[]; guessed: number; words: number };
  expect(round).toMatchObject({ guessed: 1, words: 3 });
  expect(round.sentences.map((s) => s.terms)).toEqual([["Supabase"], ["kubelet", "Redis"]]);
  expect(round.sentences[0]!.text).toBe("Can you move the auth tables over to Supabase before Friday?");
  for (const s of round.sentences) for (const t of s.terms) expect(s.text).toContain(t);
  rmSync(corpus, { recursive: true });
  rmSync(dir, { recursive: true });
});

/** A 16 kHz mono WAV of silence. */
function wavOf(samples: number) {
  const pcm = new Uint8Array(samples * 2);
  const head = new DataView(new ArrayBuffer(44));
  [..."RIFF"].forEach((c, i) => head.setUint8(i, c.charCodeAt(0)));
  head.setUint32(4, 36 + pcm.length, true);
  [..."WAVEfmt "].forEach((c, i) => head.setUint8(8 + i, c.charCodeAt(0)));
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, 1, true);
  head.setUint32(24, 16000, true);
  head.setUint32(28, 32000, true);
  head.setUint16(32, 2, true);
  head.setUint16(34, 16, true);
  [..."data"].forEach((c, i) => head.setUint8(36 + i, c.charCodeAt(0)));
  head.setUint32(40, pcm.length, true);
  return new Uint8Array([...new Uint8Array(head.buffer), ...pcm]);
}

function lexiconDir() {
  const dir = mkdtempSync(join(tmpdir(), "ear-lexicon-"));
  const entry = (term: string, aliases: string[]) => ({ term, aliases, sources: ["messages"], said: 3, lastSeen: "2026-12-01", heard: { right: 0, of: 5 }, corrected: 0, pinned: false });
  writeFileSync(lexiconFiles(dir).lexicon, JSON.stringify({ builtAt: "2026-12-08T00:00:00.000Z", entries: [entry("Tailscale", ["tail scale"]), entry("kubelet", ["cube lit"])] }));
  return dir;
}

test("every take hears the session's words, then the lexicon's with how each is misheard", async () => {
  const dir = lexiconDir();
  const { url } = start({ final: async (_, hints) => hints.map((h) => [h.term, ...h.aliases].join("=")).join("|") }, { lexicon: lexiconStore(dir) });
  const session = earTranscriber({ url, secret: SECRET }).open({ hints: ["T-3PO", "tailscale"] });
  session.push(frame());
  expect(await session.end()).toEqual({ text: "T-3PO|tailscale=tail scale|kubelet=cube lit" });
  rmSync(dir, { recursive: true });
});

test("the Words page reads the lexicon and changes it, only with the secret, and a removal outlives a rebuild", async () => {
  const dir = lexiconDir();
  const { url } = start({}, { lexicon: lexiconStore(dir) });
  const http = `${url.replace("ws:", "http:")}/ear/lexicon`;
  const call = (secret: string, body?: object) =>
    fetch(http, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" }, body: body && JSON.stringify(body) });
  const terms = async (r: Response) => ((await r.json()) as { entries: { term: string }[] }).entries.map((e) => e.term);

  expect((await call("wrong")).status).toBe(401);
  expect((await call("wrong", { op: "remove", term: "kubelet" })).status).toBe(401);
  expect(await terms(await call(SECRET))).toEqual(["Tailscale", "kubelet"]);
  expect(await terms(await call(SECRET, { op: "remove", term: "kubelet" }))).toEqual(["Tailscale"]);
  expect(await terms(await call(SECRET, { op: "add", term: "Grafana", aliases: ["graph ana"] }))).toEqual(["Grafana", "Tailscale"]);
  expect((await call(SECRET, { op: "drop", term: "x" })).status).toBe(400);
  expect(statSync(lexiconFiles(dir).edits).mode & 0o777).toBe(0o600);

  writeFileSync(lexiconFiles(dir).lexicon, JSON.stringify({ builtAt: "2026-12-09T00:00:00.000Z", entries: [{ term: "kubelet", aliases: [], sources: ["messages"], said: 2 }, { term: "Tailscale", aliases: [], sources: ["messages"], said: 2 }] }));
  expect(await terms(await call(SECRET))).toEqual(["Grafana", "Tailscale"]);
  rmSync(dir, { recursive: true });
});

test("a correction notes the words it changed, never the sentence", async () => {
  const dir = lexiconDir();
  const fix: Reviser = { revise: async () => "Move the ear behind Tailscale, then ask Siobhan.", close() {} };
  const { url } = start({ final: async () => "um move the ear behind tail scale then ask shivon" }, { reviser: fix, lexicon: lexiconStore(dir) });
  const session = earTranscriber({ url, secret: SECRET }).open({ revise: true });
  session.push(frame());
  await session.end();
  await new Promise((r) => setTimeout(r, 100));
  const file = lexiconFiles(dir).corrections;
  expect(readFileSync(file, "utf8").trim().split("\n").map((l) => { const { heard, wrote } = JSON.parse(l); return [heard, wrote]; })).toEqual([["tail scale", "Tailscale"], ["shivon", "Siobhan"]]);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  rmSync(dir, { recursive: true });
});

test("a practice take is corrected like any other and teaches the lexicon nothing", async () => {
  const dir = lexiconDir();
  const fix: Reviser = { revise: async () => "Move the ear behind Tailscale.", close() {} };
  const { url } = start({ final: async () => "move the ear behind tail scale" }, { reviser: fix, lexicon: lexiconStore(dir) });
  const revised: string[] = [];
  const session = earTranscriber({ url, secret: SECRET, practice: true }).open({ revise: true, onRevised: (t) => revised.push(t) });
  session.push(frame());
  await session.end();
  await new Promise((r) => setTimeout(r, 100));
  expect(revised).toEqual(["Move the ear behind Tailscale."]);
  expect(await earCorrector({ url, secret: SECRET, practice: true })("move the ear behind tail scale", { words: [], context: [] })).toBe("Move the ear behind Tailscale.");
  expect(existsSync(lexiconFiles(dir).corrections)).toBe(false);
  rmSync(dir, { recursive: true });
});

test("the ear counts each correction it asks for, the operator's takes apart from practice ones, and serves the counts only with the secret", async () => {
  const dir = mkdtempSync(join(tmpdir(), "t3ven-timing-"));
  const fix: Reviser = { revise: async (text) => (text.startsWith("stop") ? "Stop." : text), close() {} };
  const timings = { log: timingLog(join(dir, "ear.json"), { using: () => ({ model: "haiku", effort: "low" }) }), dir };
  const { url } = start({}, { reviser: fix, timings });
  const correct = (practice: boolean, text: string) => earCorrector({ url, secret: SECRET, practice })(text, { words: [], context: [] });
  await correct(false, "stop");
  await correct(false, "Leave it.");
  await correct(true, "stop");
  await new Promise((r) => setTimeout(r, 50));
  const ear = { url, secret: SECRET };
  const { windows } = await readCorrectionStats(ear);
  expect(windows.hour.real).toMatchObject({ asked: 2, inTime: 2, unchanged: 1 });
  expect(windows.hour.practice).toMatchObject({ asked: 1, inTime: 1, unchanged: 0 });
  expect(windows.day.all.asked).toBe(3);
  await expect(readCorrectionStats({ url, secret: "wrong" })).rejects.toThrow("the ear answered 401");
  rmSync(dir, { recursive: true });
});

const reviser = (ms: number, calls: { text: string; recent: readonly string[] }[] = []): Reviser => ({
  revise: async (text, context) => {
    calls.push({ text, recent: context.recent });
    await new Promise((r) => setTimeout(r, ms));
    return `${text}, corrected`;
  },
  close() {},
});

test("a session that asks for it gets the final at once, then its revision", async () => {
  const calls: { text: string; recent: readonly string[] }[] = [];
  const { url } = start({}, { reviser: reviser(50, calls) });
  const heard: string[] = [];
  const session = earTranscriber({ url, secret: SECRET }).open({
    revise: true,
    context: ["Edit earClient.ts"],
    onFinal: (t) => heard.push(`final ${t}`),
    onRevised: (t) => heard.push(`revised ${t}`),
  });
  session.push(frame());
  expect(await session.end()).toEqual({ text: "final 1 frames" });
  expect(heard).toEqual(["final final 1 frames"]);
  await new Promise((r) => setTimeout(r, 150));
  expect(heard).toEqual(["final final 1 frames", "revised final 1 frames, corrected"]);
  expect(calls).toEqual([{ text: "final 1 frames", recent: ["Edit earClient.ts"] }]);
});

test("a revision later than the deadline is dropped, and none is made unasked", async () => {
  const calls: { text: string; recent: readonly string[] }[] = [];
  const { url } = start({}, { reviser: reviser(REVISE_WITHIN_MS + 300, calls) });
  const revised: string[] = [];
  const late = earTranscriber({ url, secret: SECRET }).open({ revise: true, onRevised: (t) => revised.push(t) });
  late.push(frame());
  await late.end();
  await new Promise((r) => setTimeout(r, REVISE_WITHIN_MS + 500));
  expect(revised).toEqual([]);

  const unasked = earTranscriber({ url, secret: SECRET }).open({ onRevised: (t) => revised.push(t) });
  unasked.push(frame());
  await unasked.end();
  await new Promise((r) => setTimeout(r, 100));
  expect(revised).toEqual([]);
  expect(calls.length).toBe(1);
}, 10_000);

test("the ear revises a final another engine wrote, with the session's words and lines", async () => {
  const calls: { text: string; recent: readonly string[] }[] = [];
  const { url } = start({}, { reviser: reviser(50, calls) });
  const correct = earCorrector({ url, secret: SECRET });
  expect(await correct("open ear client", { words: [{ term: "earClient.ts", aliases: ["ear client"] }], context: ["Edit earClient.ts"] })).toBe("open ear client, corrected");
  expect(calls).toEqual([{ text: "open ear client", recent: ["Edit earClient.ts"] }]);
  expect(await correct("ok", { words: [], context: [] })).toBe("ok, corrected");
});

test("the models live on the ear: read and changed with the secret, kept in a private file, and a correction change starts the next utterance's model", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "ear-settings-")), "settings.json");
  const made: string[] = [];
  const switchable = switchableReviser("claude", { model: "haiku", effort: "low" }, (_bin, c) => {
    made.push(`${c.model} ${c.effort}`);
    return { revise: async (t) => `${c.model}: ${t}`, close() {} };
  });
  const settings = earSettings({ file, reviser: switchable, running: "parakeet", installed: ["parakeet"] });
  const { url } = start({}, { reviser: switchable, settings });
  const ear = { url, secret: SECRET };
  const read = await readEarSettings(ear);
  expect(read).toMatchObject({ correction: { model: "haiku", effort: "low" }, cutoffMs: REVISE_WITHIN_MS, engine: { running: "parakeet", next: "parakeet", installed: ["parakeet"] } });
  // The parts with no setting, as the ear runs them, so the phone's line cannot go stale.
  expect(read.fixed.map((p) => p.name)).toEqual(["Moonshine base", "Silero VAD v5", "Five Piper voices"]);
  expect((await readEarSettings({ url, secret: "wrong" }).catch((e: Error) => e.message))).toMatch(/401/);
  expect((await writeEarSettings(ear, { correction: { model: "sonnet", effort: "medium" } })).correction).toEqual({ model: "sonnet", effort: "medium" });
  expect(await switchable.revise("hi", { vocabulary: [], recent: [] })).toBe("sonnet: hi");
  expect(made).toEqual(["haiku low", "sonnet medium"]);
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ correction: { model: "sonnet", effort: "medium" }, engine: null });
  expect(statSync(file).mode & 0o777).toBe(0o600);
  await writeEarSettings(ear, { correction: { model: "off", effort: "low" } });
  expect(switchable.on()).toBe(false);
  expect(await switchable.revise("hi", { vocabulary: [], recent: [] })).toBeNull();
  expect(await writeEarSettings(ear, { engine: "whisper" }).catch((e: Error) => e.message)).toMatch(/400/);
});

const OPERATOR = { login: "op@github", origins: [] };
const SERVE = { "tailscale-user-login": "op@github" };

/** One utterance over a raw socket whose upgrade carries these headers, as Tailscale Serve sends them. */
async function speakWith(url: string, headers: Record<string, string>, secret: string) {
  const ws = new WebSocket(url, { headers } as unknown as string[]);
  const got: { closed?: number; final?: string } = {};
  const done = new Promise<void>((resolve) => {
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as { type: string; text?: string };
      if (m.type === "final") ((got.final = m.text), ws.close(), resolve());
    };
    ws.onclose = (e) => ((got.closed ??= e.code), resolve());
  });
  await new Promise((r) => (ws.onopen = r));
  ws.send(JSON.stringify({ type: "start", secret, hints: [], context: [], revise: false }));
  ws.send(frame());
  ws.send(JSON.stringify({ type: "end" }));
  await done;
  return got;
}

test("the operator over the tailnet talks with no secret; anyone else still needs it", async () => {
  const { url } = start({}, { trust: OPERATOR });
  expect(await speakWith(url, SERVE, "")).toEqual({ final: "final 1 frames" });
  expect((await speakWith(url, {}, "")).closed).toBe(4401);
  expect((await speakWith(url, { "tailscale-user-login": "friend@github" }, "")).closed).toBe(4401);
  expect((await speakWith(url, { ...SERVE, origin: "https://evil.example" }, "")).closed).toBe(4401);
  expect(await speakWith(url, {}, SECRET)).toEqual({ final: "final 1 frames" });
});

test("over the tailnet the ear's routes need no secret, whoami names the operator, and Funnel is refused", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ear-tailnet-"));
  const correction = switchableReviser(null, { model: "haiku", effort: "low" });
  const { url } = start({}, { trust: OPERATOR, settings: earSettings({ file: join(dir, "settings.json"), reviser: correction, running: "parakeet", installed: ["parakeet"] }) });
  const http = url.replace("ws:", "http:");
  expect((await fetch(`${http}/ear/settings`, { headers: SERVE })).status).toBe(200);
  expect((await fetch(`${http}/ear/settings`)).status).toBe(401);
  expect(await (await fetch(`${http}/ear/whoami`, { headers: SERVE })).json()).toEqual({ login: "op@github" });
  expect((await fetch(`${http}/ear/whoami`)).status).toBe(401);
  expect((await fetch(`${http}/ear/settings`, { headers: { ...SERVE, "tailscale-funnel-request": "?1", authorization: `Bearer ${SECRET}` } })).status).toBe(403);
  rmSync(dir, { recursive: true });
});

describe("wake mode", () => {
  /** The fake's words follow the loudness: 1000 is ordinary talk, 2000 says the name. */
  const said = (s: Float32Array) => (s.some((v) => Math.abs(v - 2000 / 32768) < 1e-6) ? "Hey T-3PO, start a thread" : "so the build is green again");
  const PHRASES = ["Hey T-3PO", "T-3PO"];

  test("talk without the name reaches no client, no log, no correction and no disk; a stretch with it becomes a take", async () => {
    const corpusDir = mkdtempSync(join(tmpdir(), "ear-wake-"));
    const logged: string[] = [];
    const spies = (["log", "error", "warn", "info", "debug"] as const).map((k) => spyOn(console, k).mockImplementation((...a: unknown[]) => void logged.push(a.map(String).join(" "))));
    let revisions = 0;
    const reviser: Reviser = { revise: async () => (revisions++, "revised"), close() {} };
    try {
      const { url } = start({ partial: async (s) => said(s), final: async (s) => `final ${s.length / 1600} frames: ${said(s)}` }, { reviser, corpusDir });
      const got: string[] = [];
      const ws = new WebSocket(url);
      ws.binaryType = "arraybuffer";
      ws.onmessage = (e) => got.push(String(e.data));
      await new Promise((r) => (ws.onopen = r));
      ws.send(JSON.stringify({ type: "start", secret: SECRET, hints: [], context: [], revise: true, wake: { phrases: PHRASES } }));
      for (let i = 0; i < 40; i++) ws.send(frame(1000));
      for (let i = 0; i < 4; i++) ws.send(silence());
      await Bun.sleep(300);
      expect(got).toEqual([]);
      for (let i = 0; i < 10; i++) ws.send(frame(2000));
      for (let end = Date.now() + 2000; !got.some((m) => m.includes('"woke"')) && Date.now() < end; ) await Bun.sleep(10);
      for (let i = 0; i < 4; i++) ws.send(silence());
      for (let end = Date.now() + 2000; !got.some((m) => m.includes('"final"')) && Date.now() < end; ) await Bun.sleep(10);
      await Bun.sleep(100);
      const types = got.map((m) => (JSON.parse(m) as { type: string }).type);
      expect(types[0]).toBe("woke");
      expect(types.at(-1)).toBe("final");
      expect(types).not.toContain("revised");
      // The take holds only the named stretch: its lead and its ten frames, then the silence that ended it.
      const final = JSON.parse(got.at(-1)!) as { text: string };
      expect(final.text).toMatch(/^final (\d+) frames: Hey T-3PO/);
      expect(Number(/final (\d+)/.exec(final.text)![1])).toBeLessThan(25);
      for (const m of [...got, ...logged]) expect(m).not.toContain("build is green");
      expect(revisions).toBe(0);
      expect(readdirSync(corpusDir)).toEqual([]);
      ws.close();
    } finally {
      for (const s of spies) s.mockRestore();
      rmSync(corpusDir, { recursive: true, force: true });
    }
  });

  test("the client says when the ear woke, then the take runs as any other", async () => {
    const { url } = start({ partial: async (s) => said(s), final: async (s) => said(s) });
    let woke = 0;
    const partials: string[] = [];
    const session = earTranscriber({ url, secret: SECRET }).open({ wake: { phrases: PHRASES, onWoke: () => woke++ }, onPartial: (t) => partials.push(t) });
    for (let i = 0; i < 30; i++) session.push(frame(1000));
    for (let i = 0; i < 4; i++) session.push(silence());
    await Bun.sleep(200);
    expect(woke).toBe(0);
    expect(partials).toEqual([]);
    for (let i = 0; i < 8; i++) session.push(frame(2000));
    for (let i = 0; i < 4; i++) session.push(silence());
    expect(await session.end()).toEqual({ text: "Hey T-3PO, start a thread" });
    expect(woke).toBe(1);
    expect(partials[0]).toBe("Hey T-3PO, start a thread");
  });
});
