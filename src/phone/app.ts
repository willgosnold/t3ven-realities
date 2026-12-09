// The phone side of the app: holds the session and the ear setting, runs pairing, and keeps the
// page and the boot code told. The boot code follows `onState` and feeds live status back.
import { earFor, loadEar, parseEar, saveEar, type Ear, type EarSetting } from "../config/ear.ts";
import { checkSession, claimSession, pair, parseOrigin, parsePairing, type PairResult } from "../config/pairing.ts";
import {
  forgetSession,
  loadSession,
  saveSession,
  sessionClock,
  type DevEnv,
  type Origin,
  type Session,
  type Store,
} from "../config/session.ts";
import { checkEar } from "../voice/check.ts";
import { earTranscriber } from "../voice/earClient.ts";
import type { VoiceProblem } from "../voice/problems.ts";
import type { Transcriber } from "../voice/transcriber.ts";
import { NO_PHRASES, type Phrases } from "../hud/phrases.ts";
import { openPhraseBook, type PhraseBook } from "./phrases.ts";
import type { RestSettings } from "../hud/state.ts";
import { loadRest, saveRest } from "./rest.ts";
import { afterCheck, loadHardware, saveHardware, type CheckRun, type HardwareSettings } from "./hardware.ts";
import type { Findings } from "../hud/check.ts";
import { G2, type Hardware } from "../surface/profile.ts";
import type { SurfaceKind } from "../surface/surface.ts";
import { loadVoice, saveVoice, type VoiceSettings } from "./voice.ts";
import { mountPhonePage, type EarNote, type RefusedView, type T3poView } from "./page.ts";
import { allowRefused, readRefused, type Refused } from "../config/refused.ts";
import { observe, readServices, statusUrls, type ServiceView } from "../config/services.ts";
import { mountWords } from "./words.ts";
import type { ModelChoice } from "../t3/models.ts";
import type { ModelSelection } from "../t3/types.ts";
import { activeSession, type Live, type PhoneState } from "./state.ts";
import { digestUrl, loadDigestAddress, parseDigestAddress, saveDigestAddress } from "../config/digest.ts";
import { readDigestSettings, writeDigestSettings, type DigestEndpoint, type DigestSettings } from "../digest/client.ts";
import { readEarSettings, writeEarSettings, type Correction, type EarSettings } from "../voice/earSettings.ts";
import { readCorrectionStats } from "../voice/corrections.ts";
import { NO_MODELS, type ModelsView, type Remote } from "./models.ts";
import { NO_WAKE, type WakeView } from "./wake.ts";
import { parseWakePhrases } from "../voice/address.ts";
import { gatewayUrl, readWake as readWake_, writeWake } from "../voice/wakeClient.ts";

export interface PhoneOptions {
  readonly root: HTMLElement;
  readonly store: Store;
  readonly dev?: DevEnv;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
  readonly transcriber?: (ear: Ear) => Transcriber;
  /** A session to connect with, or null when there is none. Called on every change. */
  onSession?(session: Session | null): void;
  /** Every state change. `activeSession` and `unpaired` of it say what the app should do. */
  onState?(state: PhoneState): void;
  /** Starts T-3PO fresh on the paired server. Rejects when that failed. */
  resetT3po?(): Promise<void>;
  /** The models the paired server offers, as T3 Code's picker lists them. */
  listModels?(): Promise<ModelChoice[]>;
  /** Puts T-3PO's thread on this model from its next turn. Rejects when T3 refused. */
  setT3poModel?(model: ModelSelection): Promise<void>;
  /** What a new T-3PO starts on. */
  t3poDefault?: ModelSelection;
  /** The operator's phrases, on load and on every change, for Quick reply. */
  onPhrases?(phrases: Phrases): void;
  /** The rest settings, once at launch and on every change. */
  onRest?(settings: RestSettings): void;
  /** The surface the app runs on and the answers its profile starts with. Its answers are its own. */
  readonly device?: { readonly kind: SurfaceKind; readonly hardware: Hardware };
  /** The hardware answers, once at launch and on every change. */
  onHardware?(hardware: Hardware): void;
  /** Starts the first-day check on the glasses. */
  runCheck?(): void;
  /** The digest service's address changed, so the app connects again. */
  onDigest?(): void;
  /** Whether to listen for T-3PO's name while the display is awake: the setting, and an ear to listen with. At launch and on every change. */
  onListen?(on: boolean): void;
  /** The operator's wake phrases, as the gateway keeps them: once read and on every change. */
  onWake?(phrases: readonly string[]): void;
  /** T-3PO's own Undo, from the Wake phrases section. */
  undoT3po?(): void;
  /**
   * Where to claim a session over the tailnet with no code: on launch with none, when one ends, and
   * when the form is sent with an address and no code. Absent: codes only.
   */
  readonly tailnet?: { readonly origin: Origin; readonly app: "pocket" | "glasses" };
}

export interface PhoneApp {
  /** Connection state and attention count from the T3 client. Ignored unless paired. */
  setLive(live: Live): void;
  /** The T3 client was refused. Asks the server, and shows "pair again" if the session is dead. */
  recheck(): Promise<void>;
  readonly state: () => PhoneState;
  /** The ear for the paired server, or null until the operator sets it up. */
  readonly ear: () => Ear | null;
  /** Whether the final text sends itself after a countdown. Off unless the operator turned it on. */
  readonly autoSend: () => boolean;
  /** The voice settings, the speech engine and its correction among them. */
  readonly voice: () => VoiceSettings;
  /** Why the last try to talk failed, shown by the ear setting, or null once talking works. */
  earProblem(problem: VoiceProblem | null): void;
  /** Quick reply's phrases, which the page shows and lets the operator prune. */
  readonly phrases: PhraseBook;
  /** The model T-3PO's thread has, read from the shell; null when there is no T-3PO. */
  t3poModel(model: ModelSelection | null): void;
  /** The first-day check finished on this surface: its answers become the switches, and its table shows. */
  checkDone(found: Findings): void;
  /** Where the digest service is, with the session's T3 token, or null while unpaired. */
  readonly digestEndpoint: () => DigestEndpoint | null;
  /** Whether T3 Code's Suggest next prompt is on, read from the server. Null: not known. */
  suggestions(on: boolean | null): void;
  /** Titles of the threads T-3PO's latest run launched that still work, read from the shell. */
  t3poLaunched(titles: readonly string[]): void;
}

const CONNECTING: Live = { connection: "connecting", needsYou: null };
/** How often a paired page asks the services on the T3 machine whether they hold T3. */
const SERVICES_EVERY_MS = 15_000;
const MAX_TIMER_MS = 2 ** 31 - 1;

export async function startPhone(opts: PhoneOptions): Promise<PhoneApp> {
  const fetchFn = opts.fetch ?? ((input, init) => fetch(input, init));
  const now = opts.now ?? Date.now;
  let state: PhoneState = { kind: "unpaired", address: "", notice: null, keep: null };
  let expiryTimer: ReturnType<typeof setTimeout> | undefined;
  let ear: EarSetting | null = await loadEar(opts.store);
  let voice: VoiceSettings = await loadVoice(opts.store);
  let rest: RestSettings = await loadRest(opts.store);
  opts.onRest?.(rest);
  const device = opts.device ?? { kind: "glasses" as const, hardware: G2.hardware };
  let hardware: HardwareSettings = await loadHardware(opts.store, device.kind, device.hardware);
  opts.onHardware?.(hardware.hardware);
  const setHardware = (next: HardwareSettings) => {
    hardware = next;
    saveHardware(opts.store, device.kind, hardware).catch((e) => console.warn(`[t3ven] could not store the hardware answers: ${e}`));
    opts.onHardware?.(hardware.hardware);
    draw();
  };
  let note: EarNote | null = null;
  let phrases: Phrases = NO_PHRASES;
  let t3po: T3poView = { current: undefined, fallback: opts.t3poDefault ?? { instanceId: "", model: "" }, catalog: null, catalogFailed: false };
  let modelsAsked = 0;
  let digestAddress: string | null = await loadDigestAddress(opts.store);
  let models: ModelsView = NO_MODELS;
  let modelsRead = 0;
  let wake: WakeView = NO_WAKE;
  let wakeRead = 0;
  let refused: RefusedView = { list: null, failed: null };
  let services: ServiceView[] = [];
  let servicesTimer: ReturnType<typeof setInterval> | undefined;
  const currentEar = () => {
    const session = activeSession(state);
    return earFor(ear, session?.origin ?? null, session?.source === "tailnet") ?? opts.dev?.ear ?? null;
  };
  /** Only the ear listens for the name, so with none set up nothing listens and the strip shows no mark. */
  let listened: boolean | null = null;
  const listening = () => {
    const on = voice.listen && currentEar() !== null;
    if (on !== listened) opts.onListen?.((listened = on));
  };

  const page = mountPhonePage(opts.root, {
    pair: (address, code) => void submit(address, code),
    pairAgain: () => {
      const address = state.kind === "failed" ? state.address : "session" in state ? state.session.origin : "";
      set({ kind: "unpaired", address, notice: null, keep: activeSession(state) });
    },
    keep: () => {
      const keep = activeSession(state);
      if (keep && state.kind !== "paired") set({ kind: "paired", session: keep, live: CONNECTING });
    },
    forget: () => void forget(),
    saveEar(address, secret) {
      if (state.kind !== "paired") return false;
      const parsed = parseEar(address, secret, state.session.origin, ear);
      if (!parsed.ok) {
        page.fieldError(`ear-${parsed.field}`, parsed.reason);
        return false;
      }
      setEar(parsed.setting);
      return true;
    },
    clearEar: () => setEar(null),
    resetT3po: () => opts.resetT3po?.() ?? Promise.reject(new Error("no T3 connection")),
    loadModels: () => void loadModels(),
    setT3poModel: (model) => opts.setT3poModel?.(model) ?? Promise.reject(new Error("no T3 connection")),
    testEar: () => void testEar(),
    setAutoSend: (on) => setVoice({ autoSend: on }),
    setSpeech: (change) => setVoice(change),
    setListen(on) {
      setVoice({ listen: on });
      listening();
    },
    setRest(change) {
      rest = { ...rest, ...change };
      saveRest(opts.store, rest).catch((e) => console.warn(`[t3ven] could not store the rest setting: ${e}`));
      opts.onRest?.(rest);
      draw();
    },
    setSwitch: (key, on) => setHardware({ ...hardware, hardware: { ...hardware.hardware, [key]: on } }),
    runCheck: () => opts.runCheck?.(),
    allowRefused: (r) => void allow(r),
    removePhrase: (key) => book.remove(key),
    setLearning: (on) => book.setLearning(on),
    refreshModels: () => void readModels(),
    setDigest: (change) => void changeDigest(change),
    saveDigestAddress(typed) {
      const session = activeSession(state);
      if (!session) return false;
      const parsed = parseDigestAddress(typed, session.origin);
      if (!parsed.ok) {
        page.fieldError("digest-address", parsed.reason);
        return false;
      }
      digestAddress = parsed.address;
      saveDigestAddress(opts.store, digestAddress).catch((e) => console.warn(`[t3ven] could not store the digest address: ${e}`));
      opts.onDigest?.();
      void readModels();
      return true;
    },
    setCorrection: (correction: Correction) => void changeEar({ correction }),
    setEngine: (engine) => void changeEar({ engine }),
    setWake,
    refreshWake: () => void readWake(),
    undoT3po: () => opts.undoT3po?.(),
  });

  mountWords(opts.root, currentEar, fetchFn);
  const draw = () => page.render(state, now(), ear, { ...voice, note }, rest, phrases, t3po, hardware, models, refused, wake, services);

  /** Asks each service on the T3 machine whether it holds T3, so the page can name one that lost it. */
  async function readServiceHealth() {
    const session = activeSession(state);
    if (!session) return;
    const reads = await readServices(statusUrls(session.origin, { digest: digestAddress ?? opts.dev?.digest ?? null, gateway: gateway() }), fetchFn);
    if (activeSession(state) !== session) return;
    services = observe(services, reads, now());
    draw();
  }

  /** Reads the pages the T3 machine refused with the operator's login. */
  async function readRefusals() {
    const session = activeSession(state);
    if (!session) return;
    const list = await readRefused(session.origin, fetchFn);
    if (activeSession(state) !== session) return;
    refused = { ...refused, list };
    draw();
  }

  async function allow(r: Refused) {
    const session = activeSession(state);
    if (!session) return;
    const ok = await allowRefused(session.origin, r, fetchFn).then(() => true, () => false);
    refused = { ...refused, failed: ok ? null : r.origin };
    await readRefusals();
  }

  function digestEndpoint(): DigestEndpoint | null {
    const session = activeSession(state);
    return session ? { url: digestUrl(digestAddress ?? opts.dev?.digest ?? null, session.origin), token: session.token } : null;
  }

  const why = (e: unknown) => (e instanceof Error && e.name === "TimeoutError" ? "no answer" : e instanceof Error ? e.message.replace(/^.*fetch.*$/i, "can't reach it") : String(e));

  const gateway = () => {
    const session = activeSession(state);
    return session ? (opts.dev?.gateway ?? gatewayUrl(session.origin)) : null;
  };

  /** Reads the wake phrases from the gateway. Only the latest read lands; the glasses keep theirs if it fails. */
  async function readWake() {
    const base = gateway();
    if (!base) return;
    const asked = ++wakeRead;
    wake = { ...wake, phrases: { kind: "loading" } };
    draw();
    const phrases = await readWake_(base, fetchFn).then(
      (value): Remote<string[]> => ({ kind: "ok", value, saving: false, failed: false }),
      (e): Remote<string[]> => ({ kind: "unavailable", why: why(e) }),
    );
    if (asked !== wakeRead) return;
    wake = { ...wake, phrases };
    if (phrases.kind === "ok") opts.onWake?.(phrases.value);
    draw();
  }

  /** Checks the list here first, so a refused phrase says why on its field; then the gateway keeps it. */
  function setWake(next: string[]): boolean {
    const cur = wake.phrases;
    const base = gateway();
    if (cur.kind !== "ok" || !base) return false;
    const parsed = parseWakePhrases(next);
    if (!parsed.ok) {
      page.fieldError("wake-phrase", parsed.reason);
      return false;
    }
    wake = { ...wake, phrases: { ...cur, saving: true, failed: false } };
    draw();
    void writeWake(base, parsed.phrases, fetchFn).then(
      (value) => {
        wake = { ...wake, phrases: { kind: "ok", value, saving: false, failed: false } };
        opts.onWake?.(value);
        draw();
      },
      () => {
        wake = { ...wake, phrases: { ...cur, saving: false, failed: true } };
        draw();
      },
    );
    return true;
  }

  /** Reads both services' settings, and the gateway's wake phrases. Only the latest read lands. */
  async function readModels() {
    void readWake();
    const endpoint = digestEndpoint();
    const earNow = currentEar();
    if (!endpoint) return;
    const asked = ++modelsRead;
    models = { ...models, digest: { url: endpoint.url, custom: digestAddress !== null, state: { kind: "loading" } }, ear: earNow ? { kind: "loading" } : null };
    draw();
    const settle = <T,>(p: Promise<T>): Promise<Remote<T>> => p.then((value) => ({ kind: "ok", value, saving: false, failed: false }), (e) => ({ kind: "unavailable", why: why(e) }));
    const [d, e, c] = await Promise.all([
      settle(readDigestSettings(endpoint, fetchFn)),
      earNow ? settle(readEarSettings(earNow, fetchFn)) : Promise.resolve(null),
      earNow ? readCorrectionStats(earNow, fetchFn).catch(() => null) : Promise.resolve(null),
    ]);
    if (asked !== modelsRead) return;
    models = { ...models, digest: { ...models.digest, state: d }, ear: e, corrections: c };
    draw();
  }

  /**
   * Sends one change; the row then shows what the service answered, or the old value and that it
   * failed. `put` writes the row's new state into `models`.
   */
  async function sendChange<T>(cur: Remote<T> | null, put: (r: Remote<T>) => void, send: () => Promise<T> | null) {
    if (cur?.kind !== "ok") return;
    const show = (r: Remote<T>) => (put(r), draw());
    show({ ...cur, saving: true, failed: false });
    const value = await (send() ?? Promise.reject(new Error("not set up"))).catch(() => null);
    show(value ? { kind: "ok", value, saving: false, failed: false } : { ...cur, saving: false, failed: true });
  }

  const changeDigest = (change: Partial<DigestSettings>) =>
    sendChange(models.digest.state, (r) => (models = { ...models, digest: { ...models.digest, state: r } }), () => {
      const e = digestEndpoint();
      return e && writeDigestSettings(e, change, fetchFn);
    });

  const changeEar = (c: { correction?: Correction; engine?: string }) =>
    sendChange(models.ear, (r) => (models = { ...models, ear: r }), () => {
      const e = currentEar();
      return e && writeEarSettings(e, c, fetchFn);
    });
  const book = await openPhraseBook(opts.store, (next) => {
    phrases = next;
    opts.onPhrases?.(next);
    draw();
  });

  /** Reads the server's models for the T-3PO row. Only the latest read lands. */
  async function loadModels() {
    if (!opts.listModels) return;
    const asked = ++modelsAsked;
    t3po = { ...t3po, catalogFailed: false };
    draw();
    const catalog = await opts.listModels().catch(() => null);
    if (asked !== modelsAsked) return;
    t3po = catalog ? { ...t3po, catalog } : { ...t3po, catalogFailed: true };
    draw();
  }

  async function testEar() {
    const target = currentEar();
    if (!target) return setNote({ kind: "problem", problem: "no-ear" });
    setNote({ kind: "testing" });
    const result = await checkEar((opts.transcriber ?? earTranscriber)(target));
    setNote(result.ok ? { kind: "ok", ms: result.ms } : { kind: "problem", problem: result.problem });
  }

  function setVoice(change: Partial<VoiceSettings>) {
    voice = { ...voice, ...change };
    saveVoice(opts.store, voice).catch((e) => console.warn(`[t3ven] could not store the voice setting: ${e}`));
    draw();
  }

  function setNote(next: EarNote | null) {
    note = next;
    draw();
  }

  function setEar(next: EarSetting | null) {
    ear = next;
    note = null;
    saveEar(opts.store, next).catch((e) => console.warn(`[t3ven] could not store the ear: ${e}`));
    listening();
    draw();
    void readModels();
  }

  function set(next: PhoneState) {
    const before = state;
    state = next;
    draw();
    opts.onState?.(state);
    const session = activeSession(state);
    listening();
    if (activeSession(before) !== session) {
      opts.onSession?.(session);
      watchExpiry(session);
      void readModels();
      void readRefusals();
      services = [];
      clearInterval(servicesTimer);
      if (session) {
        void readServiceHealth();
        servicesTimer = setInterval(() => void readServiceHealth(), SERVICES_EVERY_MS);
      }
    }
  }

  /** Shows "pair again" the moment the clock runs out, even with the phone page closed. */
  function watchExpiry(session: Session | null) {
    clearTimeout(expiryTimer);
    if (!session?.expiresAt) return;
    expiryTimer = setTimeout(() => void recheck(), Math.min(MAX_TIMER_MS, Math.max(0, session.expiresAt - now())));
  }

  async function submit(address: string, code: string) {
    if (state.kind === "pairing") return;
    const parsed = parsePairing(address, code);
    // An address and no code: ask that server to vouch for the operator over the tailnet.
    const origin = !parsed.ok && parsed.field === "code" && opts.tailnet ? parseOrigin(address) : null;
    if (origin) return void (await connect(origin, claimSession(origin, { fetch: fetchFn, now, app: opts.tailnet!.app }), "tailnet"));
    if (!parsed.ok) return page.fieldError(parsed.field, parsed.reason);
    await connect(parsed.request.origin, pair(parsed.request, { fetch: fetchFn, now }), "code");
  }

  /** Shows the attempt, then the session it brought, or why not. A quiet attempt that fails leaves the form as it was. */
  async function connect(origin: Origin, attempt: Promise<PairResult>, via: "code" | "tailnet", loud = true): Promise<boolean> {
    const keep = activeSession(state);
    const before = state;
    set({ kind: "pairing", origin, keep, ...(via === "tailnet" ? { tailnet: true as const } : {}) });
    const result = await attempt;
    if (!result.ok) {
      set(loud ? { kind: "failed", error: result.error, address: origin, keep } : before);
      return false;
    }
    await saveSession(opts.store, result.session).catch((e) => console.warn(`[t3ven] could not store the session: ${e}`));
    set({ kind: "paired", session: result.session, live: CONNECTING });
    return true;
  }

  /** A session over the tailnet with nothing typed, or false when the tailnet does not vouch. */
  const claimQuietly = () =>
    opts.tailnet ? connect(opts.tailnet.origin, claimSession(opts.tailnet.origin, { fetch: fetchFn, now, app: opts.tailnet.app }), "tailnet", false) : Promise.resolve(false);

  async function forget() {
    if (state.kind !== "paired") return;
    const { session } = state;
    await forgetSession(opts.store).catch(() => {});
    const notice =
      session.source === "dev"
        ? "The dev token from .env.local comes back on reload."
        : session.source === "tailnet"
          ? `Forgot ${session.serverName}. Reload to connect again over your tailnet, or pair with a code.`
          : `Forgot ${session.serverName}. The server keeps the session until it expires. To end it now, run t3 auth session revoke ${session.sessionId ?? "<id>"} there.`;
    set({ kind: "unpaired", address: session.origin, notice, keep: null });
  }

  async function recheck() {
    const session = activeSession(state);
    if (!session) return;
    void readRefusals();
    void readServiceHealth();
    const check = await checkSession(session, { fetch: fetchFn, now });
    if (activeSession(state) !== session) return;
    if (check.kind === "dead") {
      if (session.source !== "dev") await forgetSession(opts.store).catch(() => {});
      set({ kind: "ended", session, reason: check.reason });
      if (session.source === "tailnet") await claimQuietly();
      return;
    }
    if (state.kind === "paired" && check.kind === "live" && check.expiresAt !== null && check.expiresAt !== session.expiresAt) {
      const updated: Session = { ...session, expiresAt: check.expiresAt };
      await saveSession(opts.store, updated).catch(() => {});
      set({ kind: "paired", session: updated, live: state.live });
    }
  }

  const loaded = await loadSession(opts.store, opts.dev);
  const clock = loaded && sessionClock(loaded, now());
  if (!loaded) {
    set({ kind: "unpaired", address: opts.tailnet?.origin ?? "", notice: null, keep: null });
    void claimQuietly();
  } else if (clock === "expired" || (loaded.source === "tailnet" && clock === "ending")) {
    // A tailnet session near its end is swapped for a fresh one, so the operator never pairs.
    if (clock === "expired") await forgetSession(opts.store).catch(() => {});
    set(clock === "expired" ? { kind: "ended", session: loaded, reason: "expired" } : { kind: "paired", session: loaded, live: CONNECTING });
    if (loaded.source === "tailnet") void claimQuietly();
  } else {
    set({ kind: "paired", session: loaded, live: CONNECTING });
    void recheck();
  }

  return {
    setLive(live) {
      if (state.kind !== "paired") return;
      if (state.live.connection === live.connection && state.live.needsYou === live.needsYou && JSON.stringify(state.live.machines ?? []) === JSON.stringify(live.machines ?? [])) return;
      set({ ...state, live });
    },
    recheck,
    state: () => state,
    ear: currentEar,
    autoSend: () => voice.autoSend,
    voice: () => voice,
    earProblem(problem) {
      if (problem === null && note?.kind !== "problem") return;
      setNote(problem && { kind: "problem", problem });
    },
    phrases: book,
    checkDone(found) {
      const run: CheckRun = { at: now(), surface: device.kind, found };
      setHardware(afterCheck(run, hardware.hardware));
    },
    t3poModel(model) {
      const was = t3po.current;
      if (was === model || (was && model && JSON.stringify(was) === JSON.stringify(model))) return;
      t3po = { ...t3po, current: model };
      draw();
      // The first time T-3PO's model is known, read the names to show it by.
      if (was === undefined && !t3po.catalog) void loadModels();
    },
    digestEndpoint,
    suggestions(on) {
      if (models.suggestions === on) return;
      models = { ...models, suggestions: on };
      draw();
    },
    t3poLaunched(titles) {
      if (titles.join("\n") === wake.launched.join("\n")) return;
      wake = { ...wake, launched: titles };
      draw();
    },
  };
}
