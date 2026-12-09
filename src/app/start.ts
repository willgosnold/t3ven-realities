// The shell: boots the phone page on a surface, keeps one T3 client on the phone's session, owns
// the one State, runs effects, paints pages. The surface is the only thing it knows of the device.
import type { Ear } from "../config/ear.ts";
import { ALLOWED_ORIGINS, parseOrigin, TAILNET_ORIGIN } from "../config/pairing.ts";
import type { DevEnv } from "../config/session.ts";
import { activeProfile, paintsAtOnce, update, view } from "../hud/loop.ts";
import { layout, PACE, paintWait, patch, type Container, type Page } from "../hud/page.ts";
import { SETTLE, SETTLE_DIRECT, type Profile } from "../surface/profile.ts";
import { initialState, top, type Msg, type Screen, type State } from "../hud/state.ts";
import { startPhone, type PhoneApp } from "../phone/app.ts";
import { saveRest } from "../phone/rest.ts";
import { activeSession } from "../phone/state.ts";
import { loadVoice, saveVoice, VOICE_DEFAULTS, type VoiceSettings } from "../phone/voice.ts";
import { connectT3, type T3Client } from "../t3/client.ts";
import { onlyTitled } from "../t3/filter.ts";
import { HOME_MACHINE, type Machine, type ShellItem, type ThreadId } from "../t3/types.ts";
import { launchCandidates } from "../t3po/undo.ts";
import { findT3po, resetT3po, setT3poModel, T3PO_DEFAULT_MODEL, T3PO_NAME } from "../t3po/t3po.ts";
import { t3Cleanup, t3Transcriber } from "../t3/speech.ts";
import { earCorrector, earTranscriber } from "../voice/earClient.ts";
import type { Transcriber } from "../voice/transcriber.ts";
import { digestWatcher } from "../digest/client.ts";
import { suggestionsOn } from "../t3/suggestion.ts";
import { createLink, liveStatus, NAV_KEY, readNav, saveNav } from "./boot.ts";
import type { Streams, Surface } from "../surface/surface.ts";
import { settle, UNSETTLED } from "../surface/settle.ts";
import { createDrivers, run } from "./drivers.ts";
import { createMachines, type Machines } from "./machines.ts";
import { listMachines, pairMachine } from "../config/machines.ts";

/** How often the app asks the home server which machines it links to, beside every wake. */
const MACHINES_EVERY_MS = 5 * 60_000;

/**
 * Development only, so a production build carries no token, origin, ear secret or filter. The
 * .env.local session and ear stand in until the phone sets them; `?dev=0` starts unpaired. The
 * title filter is the dev fence: simulated taps reach only demo threads.
 */
const dev: DevEnv =
  import.meta.env.DEV && new URLSearchParams(location.search).get("dev") !== "0"
    ? {
        origin: import.meta.env.VITE_T3_ORIGIN as string | undefined,
        token: import.meta.env.VITE_T3_TOKEN as string | undefined,
        ear: import.meta.env.VITE_EAR_URL && import.meta.env.VITE_EAR_SECRET
          ? { url: import.meta.env.VITE_EAR_URL as string, secret: import.meta.env.VITE_EAR_SECRET as string }
          : undefined,
        digest: import.meta.env.VITE_DIGEST_URL as string | undefined,
        gateway: import.meta.env.VITE_GATEWAY_URL as string | undefined,
      }
    : {};
/** Where the app claims a session over the tailnet: bob, or in development the T3 it runs against (the fake in a journey). */
const tailnetOrigin = (import.meta.env.DEV && parseOrigin((import.meta.env.VITE_T3_ORIGIN as string | undefined) ?? "")) || TAILNET_ORIGIN;
const titleFilter = import.meta.env.DEV ? ((import.meta.env.VITE_T3_TITLE_FILTER as string | undefined) ?? "") : "";
/** T-3PO's title and tag. A dev checkout's carries the demo tag, so the dev fence lets it through. */
const t3poName = titleFilter ? `${titleFilter}: ${T3PO_NAME}` : T3PO_NAME;

export function log(msg: string): void {
  console.log(`[t3ven-realities] ${msg}`);
}

export interface App {
  surface: Surface;
  dispatch(msg: Msg): void;
  streams: Streams;
  /** The ear for the paired server, or null until the operator sets it up on the phone. */
  ear(): Ear | null;
}

export async function startApp(surface: Surface): Promise<App> {
  const { store, streams } = surface;
  const stored = await store.get(NAV_KEY).catch(() => null);
  /** Screens to put back once the first shell arrives. Nothing is saved until then. */
  let restoring: Screen[] | null = readNav(stored);
  let saved = stored;
  let phone: PhoneApp | null = null;
  let state: State = initialState(surface.profile, surface.kind);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let paintedAt = 0;
  /** The layout last sent, so a data paint knows whether it would rebuild. */
  let sent: Container[] | null = null;
  /** What `settle` remembers, and when a page last went to the surface or landed there, in `performance.now()` ms. */
  let settled = UNSETTLED;
  let wroteAt = -Infinity;

  /**
   * Input paints at once. Data paints at the pace the hardware answers allow: every 0.3 s, once a
   * second when text updates are slow, and a rebuild no sooner than 2 s after the last paint when
   * rebuilds are slow (`paintWait`).
   */
  const show = (page: Page, profile: Profile, next: Container[]) => {
    clearTimeout(timer);
    timer = undefined;
    paintedAt = Date.now();
    if (patch(sent, next).kind !== "none") wroteAt = performance.now();
    sent = next;
    surface.paint(page, profile);
  };
  const schedule = (cause: "input" | "data") => {
    const page = view(state);
    const profile = activeProfile(state);
    const next = layout(page, profile);
    const wait = paintWait(cause, sent, next, profile, Date.now() - paintedAt);
    if (wait <= 0) return show(page, profile, next);
    clearTimeout(timer);
    timer = setTimeout(() => schedule("data"), wait);
  };
  const paint = () => schedule("input");
  const paintSoon = () => {
    timer ??= setTimeout(() => schedule("data"), Math.max(0, paintedAt + PACE.fastMs - Date.now()));
  };

  function dispatch(msg: Msg) {
    const prev = state;
    const step = update(state, msg);
    state = step.state;
    for (const effect of step.effects) {
      try {
        run(drivers, effect);
      } catch (e) {
        log(`${effect.type} failed: ${String(e)}`);
      }
    }
    if (paintsAtOnce(prev, state, msg)) paint();
    else paintSoon();
    if (msg.type === "voice.failed") phone?.earProblem(msg.problem);
    if (msg.type === "voice.final") phone?.earProblem(null);
    showLive();
    if (state.shell.sequence >= 0) {
      const t3po = findT3po(homeThreads(), t3poName);
      phone?.t3poModel(t3po?.model ?? null);
      phone?.t3poLaunched(t3po ? launchCandidates(t3po, homeThreads()).map((t) => (t.machine?.label ? `${t.title}  [${t.machine.label}]` : t.title)) : []);
    }
    keepNav();
  }

  function keepNav() {
    const nav = saveNav(state);
    if (restoring || nav === null || nav === saved) return;
    saved = nav;
    store.set(NAV_KEY, nav).catch((e) => log(`could not keep the screen: ${String(e)}`));
  }

  /** What the phone shows of the connection, the deck, and each other machine. */
  function showLive() {
    phone?.setLive({ ...liveStatus(state), machines: machines?.views() ?? [] });
  }

  function shell(machine: Machine, items: ShellItem[]) {
    dispatch({ type: "t3.shell", machine, items: onlyTitled(items, titleFilter) });
    // Screens come back once the home server's shell is in, whatever other machines say first.
    if (machine.id !== HOME_MACHINE || !restoring || !items.some((i) => i.kind === "snapshot" && !i.enrichment)) return;
    const screens = restoring;
    restoring = null;
    dispatch({ type: "nav.restore", screens });
  }

  /** The other machines' connections, for the home session while it lasts. */
  let machines: Machines | null = null;
  const machineOf = (threadId: ThreadId) => state.shell.threads.get(threadId)?.machine?.id ?? HOME_MACHINE;
  /** The home machine's threads: T-3PO lives there, with what it launched. */
  const homeThreads = () => [...state.shell.threads.values()].filter((t) => (t.machine?.id ?? HOME_MACHINE) === HOME_MACHINE);

  const link = createLink<T3Client>({
    connect(session) {
      const home: Machine = { id: HOME_MACHINE, label: session.serverName };
      const client: T3Client = connectT3({
        origin: session.origin,
        token: session.token,
        onStatus(status) {
          if (link.client !== client) return;
          log(status);
          dispatch({ type: "t3.connection", status });
          if (status !== "live") return;
          void suggestionsOn(client).then((on) => phone?.suggestions(on));
          const pocket = { fetch: (input: string, init?: RequestInit) => fetch(input, init) };
          machines ??= createMachines({
            list: () => listMachines(tailnetOrigin, pocket),
            pair: (id) =>
              pairMachine(tailnetOrigin, id, {
                ...pocket,
                now: Date.now,
                // A packaged build reaches only the origins in app.json; pocket and development reach any.
                allowed: (origin) => import.meta.env.DEV || surface.kind !== "glasses" || ALLOWED_ORIGINS.includes(origin),
                clientLabel: `T3ven ${surface.kind}`,
              }),
            store,
            now: Date.now,
            connect: (s, on) => connectT3({ origin: s.origin, token: s.token, onStatus: on.status, onShellItems: on.items, onRefused: on.refused }),
            dispatch: (msg) => (msg.type === "t3.shell" && msg.machine ? shell(msg.machine, msg.items) : dispatch(msg)),
            changed: showLive,
            log,
          });
          void machines.refresh();
        },
        onShellItems(items) {
          if (link.client === client) shell(home, items);
        },
        onRefused() {
          if (link.client !== client) return;
          log("T3 refused the session");
          void phone?.recheck();
        },
      });
      return client;
    },
    reset(why) {
      machines?.close();
      machines = null;
      // End what the old screens kept running, such as thread subscriptions and the clock.
      for (const effect of state.issued.values()) run(drivers, { type: "cancel", effect });
      digests.reset();
      // The phone's settings outlive a session.
      const fresh = { ...initialState(state.profile, surface.kind), phrases: state.phrases, restSettings: state.restSettings, wake: state.wake, listenForName: state.listenForName };
      state = why === null ? fresh : { ...fresh, nav: [{ kind: "pair", why }] };
      paint();
    },
  });

  /** Digests from the service beside T3, which checks the session's own token. Nothing waits on them. */
  const digests = digestWatcher(() => phone?.digestEndpoint() ?? null, { log });
  const drivers = createDrivers({
    digests,
    get autoSend() {
      return phone?.autoSend() ?? false;
    },
    get client() {
      if (!link.client) throw new Error("not paired");
      return link.client;
    },
    clientFor(threadId) {
      const id = machineOf(threadId);
      const client = id === HOME_MACHINE ? link.client : (machines?.client(id) ?? null);
      if (!client) throw new Error(`${state.shell.threads.get(threadId)?.machine?.label ?? "T3"} is not connected`);
      return client;
    },
    atHome: (threadId) => machineOf(threadId) === HOME_MACHINE,
    dispatch,
    exit: () => surface.exit(),
    learn: (sent) => phone?.phrases.learn(sent),
    checkDone: (found) => phone?.checkDone(found),
    log,
    mic: (on) => surface.mic(on),
    streams,
    threads: () => state.shell.threads.values(),
    t3poName,
    transcriber,
    ear: () => {
      const ear = phone?.ear() ?? null;
      return ear ? earTranscriber(ear) : null;
    },
  });

  /**
   * The speech-to-text the phone chose, read at every take so a change applies to the next one. T3's
   * speech needs the paired session, and the ear's correction needs the ear.
   */
  function transcriber(): Transcriber | null {
    const settings = phone?.voice() ?? VOICE_DEFAULTS;
    const ear = phone?.ear() ?? null;
    const t3 = phone ? activeSession(phone.state()) : null;
    if (settings.speech === "t3" && t3) {
      const correct = settings.correctedBy === "t3" ? t3Cleanup(t3) : ear ? earCorrector(ear) : null;
      return t3Transcriber({ origin: t3.origin, token: t3.token, correct });
    }
    return ear ? earTranscriber(ear) : null;
  }

  /** The page or the glasses app came back. Check the socket and the session now, not on the next retry. */
  const wake = (why: string) => {
    log(`wake: ${why}`);
    link.client?.wake();
    machines?.wake();
    void machines?.refresh();
    void phone?.recheck();
  };
  setInterval(() => void machines?.refresh(), MACHINES_EVERY_MS);
  surface.listen({
    input(msg) {
      const now = performance.now();
      // The first-day check counts gestures as they arrived, so they skip settling and carry their time.
      if (top(state).kind === "check") return dispatch(msg.type === "scroll" || msg.type === "tap" ? { ...msg, at: now } : msg);
      const step = settle(settled, msg, { now, wroteAt }, state.profile.hardware, surface.firmware() ? SETTLE : SETTLE_DIRECT);
      settled = step.settled;
      if (step.msg) dispatch(step.msg);
    },
    wake,
    // Only the first-day check times paints, so the loop hears of them only while it runs.
    painted(p) {
      wroteAt = performance.now();
      if (top(state).kind === "check") dispatch({ type: "painted", ...p });
    },
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") wake("visible");
    else dispatch({ type: "app.hidden" });
  });
  window.addEventListener("pagehide", () => dispatch({ type: "app.hidden" }));
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) wake("pageshow");
  });
  window.addEventListener("online", () => wake("online"));

  // Development only: the simulator cannot tap the phone page, so `?autosend=1`, `?speech=t3` and
  // `?correctedBy=t3` set the voice settings.
  if (import.meta.env.DEV) {
    const q = new URLSearchParams(location.search);
    const asked: Partial<VoiceSettings> = {
      ...(q.get("autosend") === "1" ? { autoSend: true } : {}),
      ...(q.has("speech") ? { speech: q.get("speech") === "t3" ? "t3" : "ear" } : {}),
      ...(q.has("correctedBy") ? { correctedBy: q.get("correctedBy") === "t3" ? "t3" : "ear" } : {}),
    };
    if (Object.keys(asked).length) await saveVoice(store, { ...(await loadVoice(store)), ...asked });
  }
  const restS = import.meta.env.DEV ? new URLSearchParams(location.search).get("rest") : null;
  if (restS) await saveRest(store, { afterMs: restS === "never" ? null : Number(restS) * 1000, count: true });
  phone = await startPhone({
    root: document.getElementById("phone") ?? document.body.appendChild(document.createElement("div")),
    store,
    dev,
    onState: (s) => link.follow(s),
    onRest: (settings) => dispatch({ type: "rest.settings", settings }),
    onPhrases: (phrases) => dispatch({ type: "phrases", phrases }),
    device: { kind: surface.kind, hardware: surface.profile.hardware },
    onHardware: (hardware) => dispatch({ type: "hardware", hardware }),
    runCheck: () => dispatch({ type: "check.start" }),
    onDigest: () => digests.reset(),
    onWake: (phrases) => dispatch({ type: "wake", phrases }),
    onListen: (on) => dispatch({ type: "listen.name", on }),
    undoT3po() {
      const t3po = findT3po(homeThreads(), t3poName);
      if (t3po) run(drivers, { type: "t3po.undo", threadId: t3po.id });
    },
    async resetT3po() {
      if (!link.client) throw new Error("not paired");
      await resetT3po(link.client, { threads: homeThreads(), name: t3poName });
    },
    listModels: () => link.client?.listModels() ?? Promise.reject(new Error("not paired")),
    async setT3poModel(model) {
      if (!link.client) throw new Error("not paired");
      await setT3poModel(link.client, { threads: homeThreads(), name: t3poName }, model);
    },
    t3poDefault: T3PO_DEFAULT_MODEL,
    tailnet: { origin: tailnetOrigin, app: surface.kind },
  });
  showLive();
  const app = phone;
  return { surface, dispatch, streams, ear: () => app.ear() };
}
