// The phone page: renders a PhoneState into a root element and reports what the operator taps.
import "./phone.css";
import { ALLOWED_ORIGINS, type PairError } from "../config/pairing.ts";
import { sessionClock } from "../config/session.ts";
import { hostOf, type PhoneState } from "./state.ts";

export interface PageHandlers {
  pair(address: string, code: string): void;
  /** Back to the form, keeping the address. From an error, an ended session, or the renew warning. */
  pairAgain(): void;
  /** Back to the session that still works, from a pairing started early. */
  keep(): void;
  forget(): void;
}

export interface PhonePage {
  render(state: PhoneState, now: number): void;
  /** Marks a form field with a plain reason, without leaving the form. */
  fieldError(field: "address" | "code", reason: string): void;
}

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
      <p class="lead">On the computer running T3, run <code>t3 pair</code>. Paste the pairing link it prints, or type the address and code.</p>
      ${notice ? `<p class="note">${esc(notice)}</p>` : ""}
      <label class="field">
        <span>Server address or pairing link</span>
        <input name="address" value="${esc(address)}" placeholder="https://bob.tail1234.ts.net" inputmode="url"
          autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" />
        <small data-error="address"></small>
      </label>
      <label class="field">
        <span>Pairing code</span>
        <input name="code" placeholder="ABCD EFGH JKLM" autocapitalize="characters" autocomplete="one-time-code"
          autocorrect="off" spellcheck="false" />
        <small data-error="code"></small>
      </label>
      <button class="primary" type="submit">Pair</button>
      ${keep ? `<button class="quiet" type="button" data-action="keep">Keep using ${esc(keep)}</button>` : ""}
    </form>`;
}

function paired(state: Extract<PhoneState, { kind: "paired" }>, now: number): string {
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
      : session.expiresAt
        ? `Paired${session.pairedAt ? ` ${day(session.pairedAt)}` : ""} &middot; good until ${day(session.expiresAt)}`
        : "Paired";
  return `
    <section class="card server">
      <div class="server-name">${esc(session.serverName)}</div>
      <div class="server-host">${esc(hostOf(session.origin))}</div>
      <div class="needs">${needs}</div>
      ${
        clock === "ending" && session.expiresAt
          ? `<div class="warn"><p>Pairing ends in ${daysLeft(session.expiresAt, now)} ${daysLeft(session.expiresAt, now) === 1 ? "day" : "days"}. Pair again to keep the glasses connected.</p>
             <button class="secondary" data-action="pair-again">Pair again</button></div>`
          : ""
      }
      <p class="meta">${lifetime}</p>
    </section>
    <section class="card settings" aria-label="Settings">
      <h2>Settings</h2>
      <div class="row" data-slot="ear">
        <div><div class="row-title">Ear</div><div class="row-sub">Speech-to-text address for talking to the glasses</div></div>
        <span class="soon">Soon</span>
      </div>
      <div class="row" data-slot="reset-t3po">
        <div><div class="row-title">Reset T-3PO</div><div class="row-sub">Start the concierge thread fresh</div></div>
        <span class="soon">Soon</span>
      </div>
    </section>
    <button class="danger" data-action="forget">Forget ${esc(session.serverName)}</button>`;
}

function body(state: PhoneState, now: number): string {
  switch (state.kind) {
    case "unpaired":
      return form(state.address, state.notice, state.keep?.serverName ?? null);
    case "pairing":
      return `
        <section class="card center">
          <div class="spinner" aria-hidden="true"></div>
          <h1>Pairing</h1>
          <p class="lead">Checking the code with <strong>${esc(hostOf(state.origin))}</strong>&hellip;</p>
        </section>`;
    case "paired":
      return paired(state, now);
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

export function mountPhonePage(root: HTMLElement, handlers: PageHandlers): PhonePage {
  let forgetArmed: ReturnType<typeof setTimeout> | undefined;

  root.classList.add("phone");
  root.addEventListener("submit", (e) => {
    const formEl = (e.target as HTMLElement).closest("form[data-form]") as HTMLFormElement | null;
    if (!formEl) return;
    e.preventDefault();
    const data = new FormData(formEl);
    handlers.pair(String(data.get("address") ?? ""), String(data.get("code") ?? ""));
  });
  root.addEventListener("click", (e) => {
    const button = (e.target as HTMLElement).closest("[data-action]") as HTMLButtonElement | null;
    const action = button?.dataset.action;
    if (!button || !action) return;
    if (action === "pair-again") return handlers.pairAgain();
    if (action === "keep") return handlers.keep();
    if (action !== "forget") return;
    // Forgetting is destructive: the first tap asks, a second tap within 4 s does it.
    if (forgetArmed) {
      clearTimeout(forgetArmed);
      forgetArmed = undefined;
      return handlers.forget();
    }
    const label = button.textContent ?? "";
    button.textContent = "Tap again to forget";
    button.classList.add("armed");
    forgetArmed = setTimeout(() => {
      forgetArmed = undefined;
      button.textContent = label;
      button.classList.remove("armed");
    }, 4000);
  });

  return {
    render(state, now) {
      clearTimeout(forgetArmed);
      forgetArmed = undefined;
      const pill = state.kind === "paired" ? state.live.connection : state.kind !== "ended" && state.keep ? "kept" : state.kind;
      const [tone, text] = PILL[pill] ?? PILL.unpaired!;
      root.innerHTML = `
        <header class="top">
          <div class="brand">T3ven <span>Realities</span></div>
          <div class="pill ${tone}"><i></i>${text}</div>
        </header>
        <main>${body(state, now)}</main>`;
    },
    fieldError(field, reason) {
      root.querySelectorAll<HTMLElement>("[data-error]").forEach((el) => (el.textContent = el.dataset.error === field ? reason : ""));
      const input = root.querySelector(`input[name=${field}]`) as HTMLInputElement | null;
      input?.setAttribute("aria-invalid", "true");
      input?.focus();
    },
  };
}
