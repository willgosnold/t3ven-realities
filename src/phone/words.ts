// The Words page: what the ear knows the operator says. Each word, where it came from, how often
// it is said and how the recogniser mishears it; pin one, remove one for good, or add one with the
// spellings it comes out as. The words live with the ear on bob (ear/lexicon.ts), read and
// changed through its /lexicon route with the ear's secret. One link on the phone page opens it.
import "./words.css";
import type { Ear } from "../config/ear.ts";
import { decodeShown, type Edit, type Entry, type Shown, type Source } from "../voice/lexicon.ts";

export type WordsView = { kind: "loading" } | { kind: "error"; reason: string } | { kind: "ready"; shown: Shown };

const FROM: Record<Source, string> = { t3: "your T3 words", added: "you", corrections: "corrections", messages: "your messages", people: "people", projects: "projects" };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const and = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** Where a word came from and how it fares: "From people and your messages, said 4 times, misheard 5 of 5". */
export function entryLine(e: Entry): string {
  const parts = [`From ${and(e.sources.map((s) => FROM[s]))}`];
  if (e.said) parts.push(`said ${e.said} ${e.said === 1 ? "time" : "times"}`);
  if (e.heard?.of) parts.push(e.heard.right ? `misheard ${e.heard.of - e.heard.right} of ${e.heard.of}` : `misheard every time`);
  if (e.corrected) parts.push(`corrected ${e.corrected} ${e.corrected === 1 ? "time" : "times"}`);
  return parts.join(", ");
}

/** The ear's /lexicon route, beside its socket: wss://host/ear becomes https://host/ear/lexicon. */
export const lexiconUrl = (ear: Ear) => `${ear.url.replace(/^ws/, "http").replace(/\/+$/, "")}/lexicon`;

/** "graph ana, Graf Anna" as typed into Sounds like. */
export const soundsLike = (typed: string) => [...new Set(typed.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean))];

function row(e: Entry): string {
  const heard = e.aliases.length ? `<div class="row-sub heard">Heard as ${e.aliases.map((a) => `&ldquo;${esc(a)}&rdquo;`).join(", ")}</div>` : "";
  return `
    <div class="row word" data-slot="word">
      <div>
        <div class="row-title">${esc(e.term)}${e.pinned ? ` <span class="tag">Pinned</span>` : ""}</div>
        <div class="row-sub">${esc(entryLine(e))}</div>
        ${heard}
      </div>
      <div class="word-actions">
        <button class="chip" data-words="${e.pinned ? "unpin" : "pin"}" data-term="${esc(e.term)}">${e.pinned ? "Unpin" : "Pin"}</button>
        <button class="chip" data-words="remove" data-term="${esc(e.term)}">Remove</button>
      </div>
    </div>`;
}

export function wordsHtml(view: WordsView): string {
  const head = `
    <header class="words-top">
      <button class="quiet back" data-words="close">Back</button>
      <h1>Words</h1>
    </header>`;
  if (view.kind !== "ready") {
    const body = view.kind === "loading" ? `<p class="meta">Asking the ear...</p>` : `<p class="ear-line bad" role="status">${esc(view.reason)}</p><button class="quiet" data-words="retry">Try again</button>`;
    return `${head}<section class="card">${body}</section>`;
  }
  const { entries, removed, builtAt } = view.shown;
  const built = builtAt ? `Built ${new Date(builtAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}. ` : "";
  const add = `
    <section class="card" aria-label="Add a word"><form data-words-add novalidate>
      <h2>Add a word</h2>
      <label class="field"><span>Word</span><input name="term" maxlength="50" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Grafana" /></label>
      <label class="field"><span>Sounds like</span><input name="sounds" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="graph ana, graffana" /></label>
      <small data-words-error></small>
      <button class="primary" type="submit">Add</button>
    </form></section>`;
  const list = entries.length ? entries.map(row).join("") : `<p class="meta">None yet. The lexicon builds on bob each night from your messages, people and projects.</p>`;
  const gone = removed.length
    ? `<section class="card settings" aria-label="Removed words"><h2>Removed</h2><p class="meta">These stay out when the lexicon is built again.</p>${removed
        .map((t) => `<div class="row"><div class="row-title">${esc(t)}</div><button class="chip" data-words="restore" data-term="${esc(t)}">Restore</button></div>`)
        .join("")}</section>`
    : "";
  return `${head}
    <section class="card settings" aria-label="Your words">
      <h2>Your words</h2>
      <p class="meta">${built}${entries.length} ${entries.length === 1 ? "word" : "words"} the ear listens for, best first. Words it hears right get no slot.</p>
      ${list}
    </section>
    ${add}
    ${gone}`;
}

/** Mounts the page under the phone page's root. Anything there with `data-action="words-open"` opens it. */
type Fetch = (input: string, init: RequestInit) => Promise<Response>;

export function mountWords(root: HTMLElement, ear: () => Ear | null, fetchFn: Fetch = (i, o) => fetch(i, o)): void {
  const page = document.createElement("div");
  page.className = "words-page";
  page.hidden = true;
  root.appendChild(page);
  let view: WordsView = { kind: "loading" };
  const draw = () => (page.innerHTML = wordsHtml(view));

  async function call(edit?: Edit) {
    const target = ear();
    if (!target) {
      view = { kind: "error", reason: "Set up the ear first: Settings, Ear." };
      return draw();
    }
    try {
      const res = await fetchFn(lexiconUrl(target), {
        method: edit ? "POST" : "GET",
        headers: { authorization: `Bearer ${target.secret}`, ...(edit ? { "content-type": "application/json" } : {}) },
        body: edit ? JSON.stringify(edit) : undefined,
      });
      if (res.status === 401) view = { kind: "error", reason: "The ear rejected its secret. Check it under Settings, Ear." };
      else if (res.status === 404) view = { kind: "error", reason: "This ear has no words yet. Update it on bob." };
      else if (!res.ok) view = { kind: "error", reason: `The ear answered with error ${res.status}.` };
      else view = { kind: "ready", shown: decodeShown(await res.json()) };
    } catch {
      view = { kind: "error", reason: "Can't reach the ear." };
    }
    draw();
    // A word added joins the top of the list: show it there.
    if (edit?.op === "add") window.scrollTo(0, 0);
  }

  function open(on: boolean) {
    page.hidden = !on;
    root.classList.toggle("words-open", on);
    if (on) {
      view = { kind: "loading" };
      draw();
      void call();
    }
    window.scrollTo(0, 0);
  }

  root.addEventListener("click", (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-words], [data-action='words-open']");
    if (!el) return;
    if (el.dataset.action === "words-open") return open(true);
    const op = el.dataset.words;
    const term = el.dataset.term ?? "";
    if (op === "close") return open(false);
    if (op === "retry") return void call();
    if (op === "pin" || op === "unpin" || op === "remove" || op === "restore") void call({ op, term });
  });
  root.addEventListener("submit", (e) => {
    const form = e.target as HTMLFormElement;
    if (!form.matches("form[data-words-add]")) return;
    e.preventDefault();
    const data = new FormData(form);
    const term = String(data.get("term") ?? "").trim();
    const error = form.querySelector<HTMLElement>("[data-words-error]")!;
    if (!term || term.length > 50) {
      error.textContent = "A word is 1 to 50 characters.";
      return;
    }
    void call({ op: "add", term, aliases: soundsLike(String(data.get("sounds") ?? "")).slice(0, 8) });
  });
}
