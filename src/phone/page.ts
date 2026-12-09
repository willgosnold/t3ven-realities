// The phone page: renders a PhoneState into a root element and reports what the operator taps.
import "./phone.css";
import { defaultEarUrl, earAllowed, earFor, type EarSetting } from "../config/ear.ts";
import { ALLOWED_ORIGINS, type PairError } from "../config/pairing.ts";
import { sessionClock } from "../config/session.ts";
import { learned, NO_PHRASES, type Phrases } from "../hud/phrases.ts";
import { PROBLEM_PHONE, type VoiceProblem } from "../voice/problems.ts";
import { hostOf, type Live, type PhoneState } from "./state.ts";
import { machineLine } from "../config/machines.ts";
import { REST } from "../hud/rest.ts";
import { choiceOf, describeModel, effortOf, levelFor, sameSelection, selectionFor, type ModelChoice } from "../t3/models.ts";
import type { ModelSelection } from "../t3/types.ts";
import type { RestSettings } from "../hud/state.ts";
import { restLabel, restSub } from "./rest.ts";
import { VOICE_DEFAULTS, type SpeechBy, type VoiceSettings } from "./voice.ts";
import { reportOf, unchecked, summaryOf, SWITCH_ORDER, SWITCHES, type HardwareSettings } from "./hardware.ts";
import { G2, type HardwareKey } from "../surface/profile.ts";
import type { DigestEffort, DigestModel, DigestSettings } from "../digest/client.ts";
import type { Correction } from "../voice/earSettings.ts";
import type { Refused } from "../config/refused.ts";
import { digestRow, earRows, fixedRow, NO_MODELS, speechRow, suggestionsLine, type ModelsView } from "./models.ts";
import { NO_WAKE, wakeCard, type WakeView } from "./wake.ts";
import { remedy, SERVICE_LOSS, SERVICE_TITLE, troubled, type ServiceView } from "../config/services.ts";

/** The line under the ear setting: a test running or its answer, or why talking last failed. */
export type EarNote = { kind: "testing" } | { kind: "ok"; ms: number } | { kind: "problem"; problem: VoiceProblem };

export interface VoiceView extends VoiceSettings {
  note: EarNote | null;
}

const NO_VOICE: VoiceView = { ...VOICE_DEFAULTS, note: null };

/** What the T-3PO model row shows. The thread is the source of truth; this phone keeps no copy. */
export interface T3poView {
  /** The model T-3PO's thread runs its next turn on. Null: there is no T-3PO yet. Undefined: T3 has not said. */
  current: ModelSelection | null | undefined;
  /** What a new T-3PO starts on. */
  fallback: ModelSelection;
  /** The server's models, or null until they are read. */
  catalog: ModelChoice[] | null;
  /** The last read of the models failed. */
  catalogFailed: boolean;
}

/** The pages the T3 machine refused with the operator's login, and the one bob would not allow. Null list: not read. */
export interface RefusedView {
  list: Refused[] | null;
  failed: string | null;
}

const NO_REFUSED: RefusedView = { list: null, failed: null };

const NO_T3PO: T3poView = { current: undefined, fallback: { instanceId: "", model: "" }, catalog: null, catalogFailed: false };

/** The picker's choice before it is saved. `key` is `instanceId/model`. */
interface T3poDraft {
  key: string;
  level: string | null;
}

const keyOf = (c: { instanceId: string; model: string }) => `${c.instanceId}/${c.model}`;

export interface PageHandlers {
  pair(address: string, code: string): void;
  /** Back to the form, keeping the address. From an error, an ended session, or the renew warning. */
  pairAgain(): void;
  /** Back to the session that still works, from a pairing started early. */
  keep(): void;
  forget(): void;
  /** True when the form was good and the setting is saved. False leaves the form open. */
  saveEar(address: string, secret: string): boolean;
  clearEar(): void;
  /** Starts T-3PO fresh and archives the old one. Rejects when that failed. */
  resetT3po(): Promise<void>;
  /** The T-3PO model picker opened: read the server's models again. */
  loadModels(): void;
  /** Puts T-3PO on this model from its next turn. Rejects when T3 refused. */
  setT3poModel(model: ModelSelection): Promise<void>;
  testEar(): void;
  setAutoSend(on: boolean): void;
  /** Listen for T-3PO's name while the display is awake. */
  setListen(on: boolean): void;
  /** Picks who writes down what the operator says, or who corrects T3's speech. Applies from the next take. */
  setSpeech(change: Partial<Pick<VoiceSettings, "speech" | "correctedBy">>): void;
  setRest(change: Partial<RestSettings>): void;
  /** Sets one hardware answer. */
  setSwitch(key: HardwareKey, on: boolean): void;
  /** Starts the first-day check on the glasses. */
  runCheck(): void;
  /** Lets this page in from now on: the T3 machine adds its origin to tailnet.json. */
  allowRefused(r: Refused): void;
  /** Takes one learned phrase out of Quick reply. */
  removePhrase(key: string): void;
  /** Off forgets every learned phrase and learns no more. */
  setLearning(on: boolean): void;
  /** Asks the digest service and the ear for their models again. */
  refreshModels(): void;
  /** Changes the digest's model, its effort, or both. */
  setDigest(change: Partial<DigestSettings>): void;
  /** True when the address was good and is saved. */
  saveDigestAddress(address: string): boolean;
  setCorrection(correction: Correction): void;
  setEngine(engine: string): void;
  /** Sets the whole list of wake phrases on the gateway. False: refused here, with the reason on the field. */
  setWake(phrases: string[]): boolean;
  /** Asks the gateway for the wake phrases again. */
  refreshWake(): void;
  /** T-3PO's own Undo: stops and archives what its latest run launched. */
  undoT3po(): void;
}

export type Field = "address" | "code" | "ear-address" | "ear-secret" | "digest-address" | "wake-phrase";

export interface PhonePage {
  render(state: PhoneState, now: number, ear?: EarSetting | null, voice?: VoiceView, rest?: RestSettings, phrases?: Phrases, t3po?: T3poView, hardware?: HardwareSettings, models?: ModelsView, refused?: RefusedView, wake?: WakeView, services?: ServiceView[]): void;
  /** Marks a form field with a plain reason, without leaving the form. */
  fieldError(field: Field, reason: string): void;
}

/** A section of the page. Only sections whose markup changed are replaced, so a form being typed in survives a live update. */
type Part = readonly [key: string, html: string];

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const daysLeft = (ms: number, now: number) => Math.max(1, Math.ceil((ms - now) / 86_400_000));

const PILL: Record<string, [string, string]> = {
  unpaired: ["idle", "Not paired"],
  pairing: ["busy", "Pairing"],
  failed: ["bad", "Not paired"],
  ended: ["bad", "Pair again"],
  kept: ["good", "Paired"],
  connecting: ["busy", "Connecting"],
  live: ["good", "Live"],
  offline: ["bad", "Offline"],
};

function errorCopy(error: PairError): { title: string; body: string } {
  const host = esc(hostOf(error.origin));
  switch (error.kind) {
    case "unreachable":
      return error.allowed
        ? {
            title: `Can't reach ${host}`,
            body: "Check that Tailscale is on on this phone and that T3 is running. An unused code keeps working until it expires.",
          }
        : {
            title: `This build can't reach ${host}`,
            body: `The Even app only lets T3ven talk to addresses listed in its app.json. This build allows ${ALLOWED_ORIGINS.map((o) => `<code>${esc(hostOf(o))}</code>`).join(" and ")}. Use one of those, or add yours and reinstall.`,
          };
    case "rejected":
      return {
        title: "That code didn't work",
        body: "A pairing code works once and lasts 5 minutes. Run <code>t3 pair</code> on the computer for a fresh one.",
      };
    case "not-tailnet":
      return {
        title: `${host} did not vouch for you`,
        body: "Over your tailnet, the pocket service beside T3 connects this page with no code. It did not here: check that Tailscale is on on this phone, or pair with a code from <code>t3 pair</code>.",
      };
    case "not-t3":
      return { title: "That's not a T3 server", body: `${host} answered, but not as T3 Code. Check the address and port.` };
    case "server":
      return { title: "T3 had a problem", body: `${host} answered with error ${error.status}. Try again in a moment.` };
  }
}

function form(address: string, notice: string | null, keep: string | null): string {
  return `
    <form class="card" data-form novalidate>
      <h1>Pair with your T3 server</h1>
      <p class="lead">On your tailnet, tap Pair with the address alone. Elsewhere, run <code>t3 pair</code> on the computer running T3 and paste the link it prints, or type the address and code.</p>
      ${notice ? `<p class="note">${esc(notice)}</p>` : ""}
      <label class="field">
        <span>Server address or pairing link</span>
        <input name="address" value="${esc(address)}" placeholder="https://bob.tail1234.ts.net" inputmode="url"
          autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" />
        <small data-error="address"></small>
      </label>
      <label class="field">
        <span>Pairing code</span>
        <input name="code" placeholder="Not needed on your tailnet" autocapitalize="characters" autocomplete="one-time-code"
          autocorrect="off" spellcheck="false" />
        <small data-error="code"></small>
      </label>
      <button class="primary" type="submit">Pair</button>
      ${keep ? `<button class="quiet" type="button" data-action="keep">Keep using ${esc(keep)}</button>` : ""}
    </form>`;
}

function earLine(note: EarNote | null): string {
  if (!note) return "";
  const [tone, text] =
    note.kind === "testing" ? ["", "Asking the ear..."] : note.kind === "ok" ? ["good", `The ear answers, in ${note.ms} ms.`] : ["bad", PROBLEM_PHONE[note.problem]];
  return `<p class="ear-line ${tone}" data-slot="ear-line" role="status">${esc(text)}</p>`;
}

function earRow(state: Extract<PhoneState, { kind: "paired" }>, setting: EarSetting | null, open: boolean, note: EarNote | null): string {
  const fallback = defaultEarUrl(state.session.origin);
  const tailnet = state.session.source === "tailnet";
  const ear = earFor(setting, state.session.origin, tailnet);
  const blocked = (url: string) =>
    earAllowed(url) ? "" : `<p class="note">This build can't reach ${esc(hostOf(url.replace(/^ws/, "http")).split("/")[0]!)}. Add its origin to app.json and reinstall.</p>`;
  if (!open) {
    return `
      <div class="row" data-slot="ear">
        <div><div class="row-title">Ear</div><div class="row-sub">${ear ? `${esc(ear.url)} &middot; ${setting ? "secret set" : "Connected over your tailnet"}` : "Speech-to-text for talking to the glasses"}</div></div>
        <button class="chip" data-action="ear-edit">${ear ? "Edit" : "Set up"}</button>
      </div>
      ${ear ? `<button class="quiet test" type="button" data-action="ear-test"${note?.kind === "testing" ? " disabled" : ""}>Test the ear</button>` : ""}
      ${earLine(note)}
      ${ear ? blocked(ear.url) : ""}`;
  }
  return `
    <form class="row ear" data-ear novalidate>
      <div class="row-title">Ear</div>
      <p class="row-sub">Speech-to-text for talking to the glasses. Leave the address empty to use <code>${esc(fallback)}</code>.</p>
      <label class="field">
        <span>Address</span>
        <input name="ear-address" value="${esc(setting?.address ?? "")}" placeholder="${esc(fallback)}" inputmode="url"
          autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" />
        <small data-error="ear-address"></small>
      </label>
      <label class="field">
        <span>Shared secret</span>
        <input name="ear-secret" type="password" placeholder="${setting ? "Unchanged" : ""}" autocomplete="off" />
        <small data-error="ear-secret"></small>
      </label>
      <button class="primary" type="submit">Save</button>
      ${setting ? `<button class="quiet" type="button" data-action="ear-clear">Remove</button>` : ""}
      <button class="quiet" type="button" data-action="ear-cancel">Cancel</button>
    </form>`;
}

function autoSendRow(on: boolean): string {
  return `
      <label class="row toggle" data-slot="auto-send">
        <div><div class="row-title">Send without confirming</div><div class="row-sub">What you say sends itself after a 2 second countdown. A double tap cancels. Words to T-3PO always wait for a tap.</div></div>
        <input type="checkbox" data-action="auto-send"${on ? " checked" : ""} />
      </label>`;
}

/** Listening for T-3PO's name: on by default, and only where the mic can stay open. */
export function listenRow(on: boolean, openMic: boolean): string {
  const gate = openMic ? "" : " Off on this surface until the first-day check finds the mic can stay open (Hardware).";
  return `
      <label class="row toggle" data-slot="listen">
        <div><div class="row-title">Listen for T-3PO while the display is awake</div><div class="row-sub">Say &quot;Hey T-3PO, ...&quot; with no hold, and a take for T-3PO opens; anything else is thrown away. The strip shows a dot (<b>&#9679;</b>) while the mic is open, or the word <b>mic</b> until the first-day check has seen the font draw the dot, and resting closes it. With this on, other people&#39;s speech near you streams to bob and is discarded there. It always uses the ear, even when T3 Code&#39;s speech writes your words: T3&#39;s serves one take at a time and shows first words in about 2 s.${gate}</div></div>
        <input type="checkbox" data-action="listen"${on ? " checked" : ""} />
      </label>`;
}

function restRows(rest: RestSettings, hold: boolean): string {
  const options = REST.choices.map((ms) => `<option value="${ms ?? "never"}"${ms === rest.afterMs ? " selected" : ""}>${restLabel(ms)}</option>`);
  return `
      <label class="row" data-slot="rest-after">
        <div><div class="row-title">Rest after</div><div class="row-sub">${restSub(hold)}</div></div>
        <select class="pick" data-action="rest-after">${options.join("")}</select>
      </label>
      <label class="row toggle" data-slot="rest-count">
        <div><div class="row-title">Count while resting</div><div class="row-sub">Keep a small count, such as 3 waiting, lit while the glasses rest.</div></div>
        <input type="checkbox" data-action="rest-count"${rest.count ? " checked" : ""} />
      </label>`;
}

/** The model T-3PO runs, read back from its thread, and the picker that changes it. */
function t3poModelRow(view: T3poView, draft: T3poDraft | null, open: boolean, saving: boolean, failed: boolean): string {
  const catalog = view.catalog ?? [];
  const now =
    view.current === undefined ? "Waiting for T3" : view.current === null ? `No T-3PO yet. It starts on ${esc(describeModel(view.fallback, catalog))}.` : esc(describeModel(view.current, catalog));
  const failure = failed ? `<p class="ear-line bad" role="status">T3 did not switch the model. T-3PO stays on what it had.</p>` : "";
  if (!open) {
    return `
      <div class="row" data-slot="t3po-model">
        <div><div class="row-title">T-3PO model</div><div class="row-sub">${now}</div></div>
        <button class="chip" data-action="t3po-model-edit">Change</button>
      </div>${failure}`;
  }
  const lead =
    view.current === undefined
      ? "Waiting for T3 to say which model T-3PO has."
      : view.current === null
        ? "No T-3PO yet. Saving starts it on the model you pick."
        : `Now: ${now}. A change applies from T-3PO's next turn, and its conversation carries over.`;
  const head = `
      <div class="row-title">T-3PO model</div>
      <p class="row-sub">${lead}</p>`;
  const cancel = `<button class="quiet" type="button" data-action="t3po-model-cancel">Cancel</button>`;
  if (!view.catalog || !draft) {
    const body = view.catalogFailed
      ? `<p class="ear-line bad" role="status">Could not read the models from T3.</p><button class="quiet" type="button" data-action="t3po-model-retry">Try again</button>`
      : `<p class="meta" role="status">Reading the models T3 offers...</p>`;
    return `<div class="row ear" data-slot="t3po-model">${head}${body}${cancel}</div>`;
  }
  const choice = catalog.find((c) => keyOf(c) === draft.key);
  const groups = [...new Set(catalog.map((c) => c.provider))].map(
    (provider) =>
      `<optgroup label="${esc(provider)}">${catalog
        .filter((c) => c.provider === provider)
        .map((c) => `<option value="${esc(keyOf(c))}"${keyOf(c) === draft.key ? " selected" : ""}>${esc(c.name)}</option>`)
        .join("")}</optgroup>`,
  );
  const levels = choice?.effort?.levels.map((l) => `<option value="${esc(l.id)}"${l.id === draft.level ? " selected" : ""}>${esc(l.label)}</option>`);
  const wanted = choice ? selectionFor(choice, draft.level, view.current ?? null) : null;
  // Until T3 has said whether T-3PO exists, a save could start a second one.
  const unchanged = !wanted || view.current === undefined || (!!view.current && sameSelection(wanted, view.current));
  return `
    <form class="row ear" data-t3po-model novalidate>${head}
      <label class="field">
        <span>Model</span>
        <select name="t3po-model" data-action="t3po-model">${groups.join("")}</select>
      </label>
      ${levels ? `<label class="field"><span>Reasoning</span><select name="t3po-effort" data-action="t3po-effort">${levels.join("")}</select></label>` : ""}
      <button class="primary" type="submit"${unchanged || saving ? " disabled" : ""}>${saving ? "Switching..." : view.current === null ? "Start T-3PO on it" : "Use this model"}</button>
      ${cancel}
    </form>`;
}

/**
 * The hardware answers: one switch per guess about the glasses, the first-day check that sets
 * them, and the last check's table to paste into an issue.
 */
function hardwareCard(h: HardwareSettings, refused: Refused[] | null): string {
  const rows = SWITCH_ORDER.map(
    (key) => `
      <label class="row toggle" data-slot="hw-${key}">
        <div><div class="row-title">${esc(SWITCHES[key].title)}</div><div class="row-sub">${esc(SWITCHES[key].sub)}</div></div>
        <input type="checkbox" data-action="hw" data-key="${key}"${h.hardware[key] ? " checked" : ""} />
      </label>`,
  );
  const last = h.last
    ? `
      <div class="row ear" data-slot="check-report">
        <div class="row-title">Last check</div>
        <p class="row-sub">${esc(new Date(h.last.at).toLocaleString())}, on ${h.last.surface === "pocket" ? "pocket" : "the glasses"}. ${esc(summaryOf(h.last))} The switches below are set from it. Paste the table into an issue.</p>
        <textarea class="report" readonly rows="9" aria-label="First-day check table">${esc(reportOf(h.last, refused))}</textarea>
        <button class="quiet" type="button" data-action="check-copy">Copy the table</button>
      </div>`
    : "";
  return `
    <section class="card settings" aria-label="Hardware">
      <h2>Hardware</h2>
      <p class="meta">Guesses about this device, each a switch, kept apart from any other device's. The first-day check finds the truth and sets them.</p>
      <div class="row" data-slot="check">
        <div><div class="row-title">First-day check</div><div class="row-sub">About two minutes on the glasses: one step per guess.</div></div>
        <button class="chip" data-action="check-run">Run the check</button>
      </div>
      ${last}
      ${rows.join("")}
    </section>`;
}

const MACHINE_TONE = { ok: "good", muted: "idle", bad: "bad" } as const;

/**
 * Every machine whose threads the glasses show: the paired one, then each the home server links
 * to, with its state. Nothing to paste: the home server's link is the only step.
 */
function machinesCard(server: string, live: Live, now: number): string {
  const row = (label: string, status: string, tone: string, sub: string | null) => `
      <div class="row machine" data-slot="machine">
        <div><div class="row-title">${esc(label)}</div>${sub ? `<div class="row-sub">${esc(sub)}</div>` : ""}</div>
        <div class="pill ${tone}"><i></i>${esc(status)}</div>
      </div>`;
  const [homeTone, homeStatus] = PILL[live.connection]!;
  const others = (live.machines ?? []).map((m) => {
    const line = machineLine(m.state, now);
    return row(m.label, line.status, MACHINE_TONE[line.tone], line.detail);
  });
  const none = others.length
    ? ""
    : `<p class="meta">Only ${esc(server)} so far. Link another machine to ${esc(server)} at full access in T3 Code (Settings, Connections), and its threads join the deck.</p>`;
  return `
    <section class="card settings" aria-label="Machines">
      <h2>Machines</h2>
      ${row(server, homeStatus, homeTone, "Paired here. T-3PO and the digest live on it.")}
      ${others.join("")}
      ${none}
    </section>`;
}

/** Each service on the T3 machine that lost T3, or stopped answering, for longer than a restart takes: since when, what goes missing, and the one thing to do. */
function servicesCard(server: string, views: ServiceView[], now: number): string {
  const rows = troubled(views, now).map((v) => {
    const { why, todo } = remedy(v, server);
    const at = new Date(v.since).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
    const ms = now - v.since;
    const ago = ms < 90_000 ? `${Math.round(ms / 1000)} s` : ms < 90 * 60_000 ? `${Math.round(ms / 60_000)} min` : `${Math.round(ms / 3_600_000)} h`;
    const title = `${SERVICE_TITLE[v.service]} ${v.kind === "silent" ? "stopped answering" : "lost T3"} at ${at}, ${ago} ago.`;
    return `
      <div class="row ear" data-slot="service">
        <div class="row-title">${esc(title)}</div>
        <p class="row-sub">${esc(why)} ${esc(SERVICE_LOSS[v.service])}</p>
        <p class="ear-line bad">${esc(todo)}</p>
        ${v.problem ? `<p class="meta">${esc(v.problem.detail)}</p>` : ""}
      </div>`;
  });
  if (!rows.length) return "";
  return `
    <section class="card settings" aria-label="Services">
      <h2>Services on ${esc(server)}</h2>
      ${rows.join("")}
    </section>`;
}

const WHO: Record<Refused["by"][number], string> = { pairing: "to pair", alerts: "for alerts" };

/** One line per page the T3 machine refused with the operator's login, each with one tap to let it in. */
function refusedCard(server: string, view: RefusedView): string {
  if (!view.list?.length) return "";
  const rows = view.list.map((r) => {
    const when = `${r.count} ${r.count === 1 ? "time" : "times"}, last at ${new Date(r.lastAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}, asking ${r.by.map((b) => WHO[b]).join(" and ")}.`;
    const shared = r.origin === "null";
    const failed = view.failed === r.origin ? `<p class="ear-line bad" role="status">${esc(server)} did not allow it. Only your own page can: allow it from pocket on your tailnet.</p>` : "";
    return `
      <div class="row ear" data-slot="refused">
        <div class="row-title">${esc(server)} refused a page from ${esc(r.origin)}.${shared ? "" : " Allow it?"}</div>
        <p class="row-sub">${esc(when)} ${shared ? "That page has no origin of its own, and allowing it would let any sandboxed page in. Pair it with a code instead." : "It came with your login, so it is likely yours, such as the Even app's page. Allow only a page you know."}</p>
        ${shared ? "" : `<button class="primary" type="button" data-action="refused-allow" data-origin="${esc(r.origin)}">Allow it</button>`}
      </div>${failed}`;
  });
  return `
    <section class="card settings" aria-label="Refused pages">
      ${rows.join("")}
    </section>`;
}

/** Quick reply's learned phrases: the switch, and each phrase with a way to remove it. */
function phrasesCard(phrases: Phrases, suggestions: boolean | null): string {
  const list = learned(phrases);
  const rows = list.map(
    (x) => `
      <div class="row" data-slot="phrase">
        <div><div class="row-title">${esc(x.text)}</div><div class="row-sub">Sent ${x.count} times</div></div>
        <button class="chip" data-action="phrase-remove" data-key="${esc(x.key)}">Remove</button>
      </div>`,
  );
  const empty = `<p class="meta">None yet. A short message you say or type on the glasses to two threads becomes a phrase.</p>`;
  return `
    <section class="card settings" aria-label="Quick reply phrases">
      <h2>Quick reply</h2>
      ${suggestionsLine(suggestions)}
      <label class="row toggle" data-slot="learn">
        <div><div class="row-title">Learn my phrases</div><div class="row-sub">Quick reply leads with the short messages you say or type most on the glasses, after a failure, a finished run, or into work. They stay on this phone. Turning this off forgets them.</div></div>
        <input type="checkbox" data-action="learn"${phrases.learning ? " checked" : ""} />
      </label>
      ${phrases.learning ? (rows.length ? rows.join("") : empty) : ""}
    </section>`;
}

/** Every model the app calls, one row each, with what the choice costs. */
function modelsCard(t3po: string, models: ModelsView, voice: VoiceView, digestEditing: boolean): string {
  return `
    <section class="card settings" aria-label="Models">
      <h2>Models</h2>
      <p class="meta">Each choice lives on the service that makes the call, so the glasses, pocket and Android get the same.</p>
      ${t3po}
      <div class="row" data-slot="reset-t3po">
        <div><div class="row-title">Reset T-3PO</div><div class="row-sub">Start the concierge thread fresh and archive the old one</div></div>
        <button class="chip" data-action="reset-t3po">Reset</button>
      </div>
      ${digestRow(models.digest, digestEditing)}
      ${speechRow(voice)}
      ${earRows(models.ear, models.corrections)}
      ${fixedRow(models.ear)}
    </section>`;
}

function paired(state: Extract<PhoneState, { kind: "paired" }>, now: number, ear: EarSetting | null, earOpen: boolean, voice: VoiceView, rest: RestSettings, phrases: Phrases, t3po: string, hardware: HardwareSettings, models: ModelsView, digestEditing: boolean, refused: RefusedView, wake: WakeView, services: ServiceView[]): Part[] {
  const { session, live } = state;
  const clock = sessionClock(session, now);
  const needs =
    live.needsYou === null
      ? `<div class="count muted">&ndash;</div><div class="count-label">waiting for threads</div>`
      : live.needsYou === 0
        ? `<div class="count clear">All clear</div><div class="count-label">nothing needs you</div>`
        : `<div class="count">${live.needsYou}</div><div class="count-label">${live.needsYou === 1 ? "thread needs" : "threads need"} you</div>`;
  const lifetime =
    session.source === "dev"
      ? "Using the dev token from .env.local"
      : session.source === "tailnet"
        ? `Connected over your tailnet as ${esc(session.login ?? "you")}`
        : session.expiresAt
        ? `Paired${session.pairedAt ? ` ${day(session.pairedAt)}` : ""} &middot; good until ${day(session.expiresAt)}`
        : "Paired";
  const server = `
    <section class="card server">
      <div class="server-name">${esc(session.serverName)}</div>
      <div class="server-host">${esc(hostOf(session.origin))}</div>
      <div class="needs">${needs}</div>
      ${
        clock === "ending" && session.expiresAt && session.source !== "tailnet"
          ? `<div class="warn"><p>Pairing ends in ${daysLeft(session.expiresAt, now)} ${daysLeft(session.expiresAt, now) === 1 ? "day" : "days"}. Pair again to keep the glasses connected.</p>
             <button class="secondary" data-action="pair-again">Pair again</button></div>`
          : ""
      }
      <p class="meta">${lifetime}</p>
    </section>`;
  const settings = `
    <section class="card settings" aria-label="Settings">
      <h2>Settings</h2>
      ${earRow(state, ear, earOpen, voice.note)}
      <div class="row" data-slot="words"><div><div class="row-title">Words</div><div class="row-sub">What the ear knows you say, and how it mishears it</div></div><button class="chip" data-action="words-open">See words</button></div>
      ${autoSendRow(voice.autoSend)}
      ${listenRow(voice.listen, hardware.hardware.openMic)}
      ${restRows(rest, hardware.hardware.hold)}
    </section>`;
  const forget = `<button class="danger" data-action="forget">Forget ${esc(session.serverName)}</button>`;
  return [
    ["server", server],
    ["services", servicesCard(session.serverName, services, now)],
    ["machines", machinesCard(session.serverName, live, now)],
    ["refused", refusedCard(session.serverName, refused)],
    ["settings", settings],
    ["wake", wakeCard(wake)],
    ["models", modelsCard(t3po, models, voice, digestEditing)],
    ["hardware", hardwareCard(hardware, refused.list)],
    ["phrases", phrasesCard(phrases, models.suggestions)],
    ["forget", forget],
  ];
}

function body(state: PhoneState, now: number, ear: EarSetting | null, earOpen: boolean, voice: VoiceView, rest: RestSettings, phrases: Phrases, t3po: string, hardware: HardwareSettings, models: ModelsView, digestEditing: boolean, refused: RefusedView, wake: WakeView, services: ServiceView[]): Part[] {
  if (state.kind === "paired") return paired(state, now, ear, earOpen, voice, rest, phrases, t3po, hardware, models, digestEditing, refused, wake, services);
  return [[state.kind, single(state)]];
}

function single(state: Exclude<PhoneState, { kind: "paired" }>): string {
  switch (state.kind) {
    case "unpaired":
      return form(state.address, state.notice, state.keep?.serverName ?? null);
    case "pairing":
      return `
        <section class="card center">
          <div class="spinner" aria-hidden="true"></div>
          <h1>Pairing</h1>
          <p class="lead">${state.tailnet ? "Asking" : "Checking the code with"} <strong>${esc(hostOf(state.origin))}</strong>${state.tailnet ? " over your tailnet" : ""}&hellip;</p>
        </section>`;
    case "failed": {
      const copy = errorCopy(state.error);
      return `
        <section class="card">
          <div class="badge bad" aria-hidden="true">!</div>
          <h1>${copy.title}</h1>
          <p class="lead">${copy.body}</p>
          <button class="primary" data-action="pair-again">Try again</button>
        </section>`;
    }
    case "ended": {
      const name = esc(state.session.serverName);
      const why =
        state.reason === "expired"
          ? `Your pairing with ${name} ran out${state.session.expiresAt ? ` on ${day(state.session.expiresAt)}` : ""}. Pairings last 30 days.`
          : `${name} no longer accepts this phone. The session was revoked in T3, or the server was reset.`;
      return `
        <section class="card">
          <div class="badge bad" aria-hidden="true">!</div>
          <h1>Pair again</h1>
          <p class="lead">${why} The glasses are waiting.</p>
          <button class="primary" data-action="pair-again">Pair again</button>
        </section>`;
    }
  }
}

/** What a destructive button says after its first tap. A second tap within 4 s does it. */
const CONFIRM: Record<string, string> = { forget: "Tap again to forget", "reset-t3po": "Tap again" };

export function mountPhonePage(root: HTMLElement, handlers: PageHandlers): PhonePage {
  let armed: { button: HTMLElement; label: string; timer: ReturnType<typeof setTimeout> } | null = null;
  let earOpen = false;
  let digestEditing = false;
  let t3poOpen = false;
  let t3poDraft: T3poDraft | null = null;
  let t3poSaving = false;
  let t3poFailed = false;
  /** The picker just opened: bring it into view once its fields are drawn. */
  let t3poReveal = false;
  let last: { state: PhoneState; now: number; ear: EarSetting | null; voice: VoiceView; rest: RestSettings; phrases: Phrases; t3po: T3poView; hardware: HardwareSettings; models: ModelsView; refused: RefusedView; wake: WakeView; services: ServiceView[] } | null = null;
  const shown = new Map<string, string>();

  root.classList.add("phone");
  root.innerHTML = `<header class="top"></header><main></main>`;
  const top = root.querySelector("header")!;
  const main = root.querySelector("main")!;

  function draw() {
    if (!last) return;
    const { state } = last;
    if (state.kind !== "paired") earOpen = t3poOpen = digestEditing = false;
    const { t3po } = last;
    // The picker starts on what T-3PO has, once the models are in.
    if (t3poOpen && !t3poDraft && t3po.catalog?.length) {
      const has = t3po.current ?? t3po.fallback;
      const choice = choiceOf(t3po.catalog, has) ?? t3po.catalog[0]!;
      t3poDraft = { key: keyOf(choice), level: choice === choiceOf(t3po.catalog, has) ? effortOf(has, choice) : levelFor(choice, null) };
    }
    const pill = state.kind === "paired" ? state.live.connection : state.kind !== "ended" && state.keep ? "kept" : state.kind;
    const [tone, text] = PILL[pill] ?? PILL.unpaired!;
    top.innerHTML = `
      <div class="brand">T3ven <span>Realities</span></div>
      <div class="pill ${tone}"><i></i>${text}</div>`;
    const parts = body(state, last.now, last.ear, earOpen, last.voice, last.rest, last.phrases, t3poModelRow(t3po, t3poDraft, t3poOpen, t3poSaving, t3poFailed), last.hardware, last.models, digestEditing, last.refused, last.wake, last.services);
    const sections = [...main.children] as HTMLElement[];
    if (sections.length !== parts.length || parts.some(([key], i) => sections[i]!.dataset.part !== key)) {
      shown.clear();
      main.innerHTML = parts.map(([key]) => `<div class="part" data-part="${key}"></div>`).join("");
    }
    parts.forEach(([key, html], i) => {
      if (shown.get(key) === html) return;
      shown.set(key, html);
      (main.children[i] as HTMLElement).innerHTML = html;
    });
    const picker = t3poReveal ? main.querySelector("form[data-t3po-model]") : null;
    if (picker) {
      t3poReveal = false;
      picker.scrollIntoView({ block: "nearest" });
    }
  }

  function disarm() {
    if (!armed) return;
    clearTimeout(armed.timer);
    armed.button.textContent = armed.label;
    armed.button.classList.remove("armed");
    armed = null;
  }

  root.addEventListener("submit", (e) => {
    const formEl = e.target as HTMLFormElement;
    const data = new FormData(formEl);
    const field = (name: string) => String(data.get(name) ?? "");
    if (formEl.matches("form[data-form]")) {
      e.preventDefault();
      handlers.pair(field("address"), field("code"));
    } else if (formEl.matches("form[data-t3po-model]")) {
      e.preventDefault();
      void saveT3poModel();
    } else if (formEl.matches("form[data-digest-address]")) {
      e.preventDefault();
      if (!handlers.saveDigestAddress(field("digest-address"))) return;
      digestEditing = false;
      draw();
    } else if (formEl.matches("form[data-wake]")) {
      e.preventDefault();
      const wake = last?.wake.phrases;
      const phrase = field("wake-phrase").trim();
      if (wake?.kind !== "ok" || !phrase) return;
      handlers.setWake([...wake.value, phrase]);
    } else if (formEl.matches("form[data-ear]")) {
      e.preventDefault();
      if (!handlers.saveEar(field("ear-address"), field("ear-secret"))) return;
      earOpen = false;
      draw();
    }
  });
  root.addEventListener("change", (e) => {
    const input = e.target as HTMLInputElement;
    if (input.dataset.action === "auto-send") handlers.setAutoSend(input.checked);
    if (input.dataset.action === "listen") handlers.setListen(input.checked);
    if (input.dataset.action === "speech") handlers.setSpeech({ speech: input.value as SpeechBy });
    if (input.dataset.action === "corrected-by") handlers.setSpeech({ correctedBy: input.value as SpeechBy });
    if (input.dataset.action === "rest-after") handlers.setRest({ afterMs: input.value === "never" ? null : Number(input.value) });
    if (input.dataset.action === "rest-count") handlers.setRest({ count: input.checked });
    if (input.dataset.action === "learn") handlers.setLearning(input.checked);
    if (input.dataset.action === "hw") handlers.setSwitch(input.dataset.key as HardwareKey, input.checked);
    if (input.dataset.action === "digest-model") handlers.setDigest({ model: input.value as DigestModel });
    if (input.dataset.action === "digest-effort") handlers.setDigest({ effort: input.value as DigestEffort });
    const ear = last?.models.ear;
    if (ear?.kind === "ok" && input.dataset.action === "correction-model") handlers.setCorrection({ ...ear.value.correction, model: input.value as Correction["model"] });
    if (ear?.kind === "ok" && input.dataset.action === "correction-effort") handlers.setCorrection({ ...ear.value.correction, effort: input.value as Correction["effort"] });
    if (input.dataset.action === "engine") handlers.setEngine(input.value);
    if (input.dataset.action === "t3po-model" && t3poDraft) {
      const choice = last?.t3po.catalog?.find((c) => keyOf(c) === input.value);
      if (choice) t3poDraft = { key: input.value, level: levelFor(choice, t3poDraft.level) };
      draw();
    }
    if (input.dataset.action === "t3po-effort" && t3poDraft) {
      t3poDraft = { ...t3poDraft, level: input.value };
      draw();
    }
  });
  root.addEventListener("click", (e) => {
    const button = (e.target as HTMLElement).closest("[data-action]") as HTMLButtonElement | null;
    const action = button?.dataset.action;
    if (!button || !action) return;
    if (action === "pair-again") return handlers.pairAgain();
    if (action === "keep") return handlers.keep();
    if (action === "ear-edit" || action === "ear-cancel") {
      earOpen = action === "ear-edit";
      draw();
      if (earOpen) (main.querySelector("input[name=ear-address]") as HTMLInputElement | null)?.focus();
      return;
    }
    if (action === "ear-test") return handlers.testEar();
    if (action === "models-retry") return handlers.refreshModels();
    if (action === "digest-address" || action === "digest-address-cancel") {
      digestEditing = action === "digest-address";
      return draw();
    }
    if (action === "check-run") return handlers.runCheck();
    if (action === "refused-allow") {
      const r = last?.refused.list?.find((x) => x.origin === button.dataset.origin);
      return r && handlers.allowRefused(r);
    }
    if (action === "check-copy") return void copyReport(button);
    if (action === "t3po-model-edit" || action === "t3po-model-retry") {
      t3poOpen = true;
      t3poReveal = true;
      t3poDraft = null;
      t3poFailed = false;
      handlers.loadModels();
      return draw();
    }
    if (action === "t3po-model-cancel") {
      t3poOpen = false;
      return draw();
    }
    if (action === "phrase-remove") return handlers.removePhrase(button.dataset.key ?? "");
    if (action === "wake-remove") {
      const wake = last?.wake.phrases;
      return void (wake?.kind === "ok" && handlers.setWake(wake.value.filter((x) => x !== button.dataset.key)));
    }
    if (action === "wake-retry") return handlers.refreshWake();
    if (action === "t3po-undo") {
      button.disabled = true;
      button.textContent = "Undoing...";
      return handlers.undoT3po();
    }
    if (action === "ear-clear") {
      earOpen = false;
      return handlers.clearEar();
    }
    const confirm = CONFIRM[action];
    if (!confirm) return;
    // Destructive: the first tap asks, a second tap on the same button within 4 s does it.
    if (armed?.button === button) {
      disarm();
      return action === "forget" ? handlers.forget() : void reset(button);
    }
    disarm();
    armed = { button, label: button.textContent ?? "", timer: setTimeout(disarm, 4000) };
    button.textContent = confirm;
    button.classList.add("armed");
  });

  /** Sends the draft. The row then shows what T3 reports back for the thread, not the draft. */
  async function saveT3poModel() {
    const t3po = last?.t3po;
    const choice = t3po?.catalog?.find((c) => keyOf(c) === t3poDraft?.key);
    if (!t3po || !choice || !t3poDraft || t3poSaving) return;
    t3poSaving = true;
    draw();
    const ok = await handlers.setT3poModel(selectionFor(choice, t3poDraft.level, t3po.current ?? null)).then(() => true, () => false);
    t3poSaving = false;
    t3poFailed = !ok;
    if (ok) t3poOpen = false;
    draw();
  }

  /** Copies the last check's table. Where the clipboard is refused, the text is selected to copy by hand. */
  async function copyReport(button: HTMLButtonElement) {
    const area = main.querySelector<HTMLTextAreaElement>("textarea.report");
    if (!area) return;
    const ok = await navigator.clipboard?.writeText(area.value).then(() => true, () => false);
    if (!ok) area.select();
    button.textContent = ok ? "Copied" : "Selected: copy it";
    setTimeout(() => (button.textContent = "Copy the table"), 3000);
  }

  /** The button says what is happening, then how it went, then goes back to its label. */
  async function reset(button: HTMLButtonElement) {
    const label = button.textContent ?? "";
    button.disabled = true;
    button.textContent = "Resetting...";
    const ok = await handlers.resetT3po().then(() => true, () => false);
    button.textContent = ok ? "Done" : "Failed";
    setTimeout(() => {
      button.disabled = false;
      button.textContent = label;
    }, 3000);
  }

  return {
    render(state, now, ear = null, voice = NO_VOICE, rest = REST.defaults, phrases = NO_PHRASES, t3po = NO_T3PO, hardware = unchecked(G2.hardware), models = NO_MODELS, refused = NO_REFUSED, wake = NO_WAKE, services = []) {
      last = { state, now, ear, voice, rest, phrases, t3po, hardware, models, refused, wake, services };
      draw();
    },
    fieldError(field, reason) {
      root.querySelectorAll<HTMLElement>("[data-error]").forEach((el) => (el.textContent = el.dataset.error === field ? reason : ""));
      const input = root.querySelector(`input[name=${field}]`) as HTMLInputElement | null;
      input?.setAttribute("aria-invalid", "true");
      input?.focus();
    },
  };
}
