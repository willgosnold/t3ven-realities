// The Words page: what the ear knows the operator says. Each word, the evidence that they say it,
// and how the recogniser hears it: in the operator's own recorded voice, or guessed
// from synthetic voices until a recording says. Words the voice gets right give up their slot and
// wait below; a link takes the operator to the recorder to turn guesses into facts. Pin a word,
// remove one for good, or add one with the spellings it comes out as. The words live with the ear on bob (ear/lexicon.ts), read and
// changed through its /lexicon route with the ear's secret. One link on the phone page opens it.
import "./words.css";
import type { Ear } from "../config/ear.ts";
import { decodeShown, evidenceOf, guessed, type Edit, type Entry, type Shown, type Source } from "../voice/lexicon.ts";

export type WordsView = { kind: "loading" } | { kind: "error"; reason: string } | { kind: "ready"; shown: Shown };

/** Each source as evidence, strongest first. Messages and corrections say how many instead. */
const AS: Record<Source, string | null> = {
  added: "you added it",
  t3: "one of your T3 words",
  messages: null,
  corrections: null,
  projects: "your project",
  people: "someone in your repositories",
  branches: "from a branch name",
  dependencies: "from a dependency",
  machines: "from a machine or service name",
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const times = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The evidence that the operator says a word: "You wrote it in 4 messages, your project". */
export function entryLine(e: Entry): string {
  const parts: string[] = [];
  for (const s of Object.keys(AS) as Source[]) {
    if (s === "messages" && e.said) parts.push(`you wrote it in ${times(e.said, "message", "messages")}`);
    else if (s === "corrections" && e.corrected) parts.push(`corrected to it ${times(e.corrected, "time", "times")}`);
    else if (e.sources.includes(s) && AS[s]) parts.push(AS[s]!);
  }
  const line = parts.join(", ");
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** How many of the words the operator uses, and how many are names: "12 words you use, 3 names of your projects and people." */
export function countLine(entries: readonly Entry[]): string {
  const uses = entries.filter((e) => evidenceOf(e) === "uses").length;
  const names = entries.filter((e) => evidenceOf(e) === "name").length;
  return `${times(uses, "word", "words")} you use, ${times(names, "name", "names")} of your projects and people.`;
}

const quoted = (xs: readonly string[]) => xs.map((a) => `\u201c${a}\u201d`).join(", ");

/** Where the word's hearing comes from: the operator's own voice, or synthetic voices standing in for it. */
export function evidenceLine(e: Entry): string {
  const v = e.voice;
  if (v && v.right === v.of) return `Heard right in your voice ${v.right} of ${v.of}`;
  if (v) return `${v.heard.length ? `Heard as ${quoted(v.heard)}` : "Missed"} in your voice ${v.of - v.right} of ${v.of}`;
  if (e.heard?.of) return `Guessed from synthetic voices: misheard ${e.heard.right ? `${e.heard.of - e.heard.right} of ${e.heard.of}` : "every time"}`;
  return "";
}

const earHttp = (ear: Ear) => ear.url.replace(/^ws/, "http").replace(/\/+$/, "");
/** The ear's /lexicon route, beside its socket: wss://host/ear becomes https://host/ear/lexicon. */
export const lexiconUrl = (ear: Ear) => `${earHttp(ear)}/lexicon`;
/** The ear's recorder, opened on the round made of the operator's own words. */
export const recorderUrl = (ear: Ear) => `${earHttp(ear)}/record?round=words`;

/** "graph ana, Graf Anna" as typed into Sounds like. */
export const soundsLike = (typed: string) => [...new Set(typed.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean))];

function row(e: Entry): string {
  const evidence = evidenceLine(e);
  const listens = e.aliases.length ? `<div class="row-sub heard">Listens for ${esc(quoted(e.aliases))}</div>` : "";
  return `
    <div class="row word" data-slot="word">
      <div>
        <div class="row-title">${esc(e.term)}${e.pinned ? ` <span class="tag">Pinned</span>` : ""}</div>
        <div class="row-sub">${esc(entryLine(e))}</div>
        ${evidence ? `<div class="row-sub evidence${e.voice ? " voice" : ""}">${esc(evidence)}</div>` : ""}
        ${listens}
      </div>
      <div class="word-actions">
        <button class="chip" data-words="${e.pinned ? "unpin" : "pin"}" data-term="${esc(e.term)}">${e.pinned ? "Unpin" : "Pin"}</button>
        <button class="chip" data-words="remove" data-term="${esc(e.term)}">Remove</button>
      </div>
    </div>`;
}

/** How many words are still guesses, and the way to turn them into facts. */
function recordLink(shown: Shown, recorder: string | null): string {
  const n = guessed(shown.entries);
  if (!n) return "";
  const count = `${n} ${n === 1 ? "word is" : "words are"} still only guessed from synthetic voices.`;
  return `<p class="meta record-own">${count}${recorder ? ` <a href="${esc(recorder)}" target="_blank" rel="noopener">Record your words</a>` : ""}</p>`;
}

export function wordsHtml(view: WordsView, recorder: string | null = null): string {
  const head = `
    <header class="words-top">
      <button class="quiet back" data-words="close">Back</button>
      <h1>Words</h1>
    </header>`;
  if (view.kind !== "ready") {
    const body = view.kind === "loading" ? `<p class="meta">Asking the ear...</p>` : `<p class="ear-line bad" role="status">${esc(view.reason)}</p><button class="quiet" data-words="retry">Try again</button>`;
    return `${head}<section class="card">${body}</section>`;
  }
  const { entries, confirmed, removed, builtAt } = view.shown;
  const built = builtAt ? `Built ${new Date(builtAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}. ` : "";
  const add = `
    <section class="card" aria-label="Add a word"><form data-words-add novalidate>
      <h2>Add a word</h2>
      <label class="field"><span>Word</span><input name="term" maxlength="50" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Grafana" /></label>
      <label class="field"><span>Sounds like</span><input name="sounds" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="graph ana, graffana" /></label>
      <small data-words-error></small>
      <button class="primary" type="submit">Add</button>
    </form></section>`;
  const list = entries.length ? entries.map(row).join("") : `<p class="meta">None yet. The lexicon builds on bob each night from your messages, your T3 words and your projects.</p>`;
  const fine = confirmed.length
    ? `<section class="card settings" aria-label="Heard right in your voice"><h2>Heard right in your voice</h2><p class="meta">These take no slot: the ear hears them right from you. Pin one to keep it anyway.</p>${confirmed
        .map((e) => `<div class="row word"><div><div class="row-title">${esc(e.term)}</div><div class="row-sub evidence voice">${esc(evidenceLine(e))}</div></div><button class="chip" data-words="pin" data-term="${esc(e.term)}">Pin</button></div>`)
        .join("")}</section>`
    : "";
  const gone = removed.length
    ? `<section class="card settings" aria-label="Removed words"><h2>Removed</h2><p class="meta">These stay out when the lexicon is built again.</p>${removed
        .map((t) => `<div class="row"><div class="row-title">${esc(t)}</div><button class="chip" data-words="restore" data-term="${esc(t)}">Restore</button></div>`)
        .join("")}</section>`
    : "";
  return `${head}
    <section class="card settings" aria-label="Your words">
      <h2>Your words</h2>
      <p class="words-count">${esc(countLine(entries))}</p>
      <p class="meta">${built}${entries.length} ${entries.length === 1 ? "word" : "words"} the ear listens for, best first. Words it hears right get no slot.</p>
      ${recordLink(view.shown, recorder)}
      ${list}
    </section>
    ${fine}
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
  const draw = () => {
    const target = ear();
    page.innerHTML = wordsHtml(view, target ? recorderUrl(target) : null);
  };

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
