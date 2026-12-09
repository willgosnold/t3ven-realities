// Now: the threads waiting for the operator, one card at a time, like T3 Code's sidebar. Swipe
// for the next card; the deck goes round, past the base card to the first card again. The body is
// one text container, so a swipe is a text update in place.
import type { ConnectionStatus, ThreadShell } from "../../t3/types.ts";
import { grid, type Grid, type Page } from "../page.ts";
import { attention, deck, stoppedAt, threadName, workingThreads } from "../shell.ts";
import { push, replace, wantDigest, type Effect, type Screen, type ScreenModule, type State, type Step } from "../state.ts";
import { asciiLine, foldLine, byteLength, fitWidth, paginate, SPACE_WIDTH, textWidth, wrap } from "../text.ts";
import { digestLines } from "../../digest/digest.ts";
import { factsLine } from "../facts.ts";
import { talkTo } from "../open.ts";
import { wantSuggestion } from "./quick.ts";
import { replyText } from "./thread.ts";

type Home = Extract<Screen, { kind: "home" }>;

/** The strip says the connection only when it is not live. */
const CONNECTION: Record<ConnectionStatus, string> = { live: "", connecting: "connecting", offline: "offline" };

const MACHINE_PX = 150;

/** The card's machine, on every card: where a thread runs is a fact the operator always sees. */
const machineOf = (t: ThreadShell | undefined): string => (t?.machine?.label ? fitWidth(asciiLine(t.machine.label), MACHINE_PX) : "");

/** The deck and the position on screen. `index === cards.length` is the base card. */
function shown(state: State, s: Home): { cards: ThreadShell[]; index: number } {
  const cards = deck(state);
  if (!s.at) return { cards, index: 0 };
  if (s.at.threadId === null) return { cards, index: cards.length };
  const i = cards.findIndex((t) => t.id === s.at!.threadId);
  // A card that left hands its place to the one after it.
  return { cards, index: i >= 0 ? i : Math.min(s.at.index, cards.length) };
}

/** `now`, `12m`, `3h`, `2d`. */
function ago(iso: string, now: number): string {
  const m = Math.floor((now - Date.parse(iso)) / 60_000);
  if (!now || !(m >= 1)) return "now";
  if (m < 60) return `${m}m`;
  if (m < 24 * 60) return `${Math.floor(m / 60)}h`;
  return `${Math.floor(m / (24 * 60))}d`;
}

/** What the card leads with: what T-3PO's Undo took back, the question for a thread that asks, else the reply, outcome first. */
function outcome(state: State, t: ThreadShell, glyphs: boolean): string {
  const undone = state.undone.get(t.id);
  if (undone?.stop === stoppedAt(t)) return undone.titles.map((title) => `Undone: ${foldLine(title, glyphs)}`).join("\n");
  const r = t.pendingRuntimeRequest;
  const questions = r?.kind === "user_input" ? state.questions.get(r.id) : null;
  const q = questions?.[0];
  if (q) return foldLine(q.question, glyphs) + "\n" + q.options.map((o) => `- ${foldLine(o.label, glyphs)}`).join("\n");
  return replyText(t, state.reads.get(t.id) === stoppedAt(t) ? state.feeds.get(t.id) : undefined, true, glyphs, digestLines(t, state.digests.get(t.id)));
}

const SLACK = 6;

/** What the card's glyph means, for the strip: `asked 2m ago`. */
const KIND: Record<string, string> = { "?": "asked", "!": "asked for OK", x: "failed", "+": "done", "": "done" };

/** `asked 2m ago`, `done just now`. */
function stopped(t: ThreadShell, now: number): string {
  const when = ago(stoppedAt(t), now);
  return `${KIND[attention(t).glyph.trim()]} ${when === "now" ? "just now" : `${when} ago`}`;
}

/**
 * The glyph, project and title, then as much of the outcome as fits. A title too long for its
 * line wraps onto a second, cut there if need be, and the outcome gives up that line. The facts
 * line, when there is one, sits under the title.
 */
function face(state: State, t: ThreadShell): string {
  const g = grid(state.profile);
  const glyph = attention(t).glyph.trim();
  const name = `${glyph ? `${glyph} ` : ""}${foldLine(threadName(state.shell, t), g.glyphs)}`;
  const width = g.body.width - SLACK;
  const first = wrap(name, width)[0]!;
  const more = name.slice(first.length).trim();
  const facts = factsLine(t, width);
  const lines = [first, ...(more ? [fitWidth(more, width)] : []), ...(facts ? [facts] : [])];
  const head = lines.join("\n");
  const body = paginate(outcome(state, t, g.glyphs), g.body.width, g.body.lines - 1 - lines.length, g.maxText - byteLength(head) - 2)[0]!;
  return `${head}\n\n${body}`;
}

/** Lines centred on the body, as near as spaces allow. */
function centred(g: Grid, lines: string[]): string {
  const pad = (l: string) => !l ? l : " ".repeat(Math.max(0, Math.floor((g.body.width - textWidth(l)) / 2 / SPACE_WIDTH))) + l;
  return "\n".repeat(Math.floor((g.body.lines - lines.length) / 2)) + lines.map(pad).join("\n");
}

/** After the last card: all clear or the end of the deck, and who is working. Before T3 answers, only that it is on its way. */
function baseFace(state: State, waiting: number): string {
  const g = grid(state.profile);
  if (state.shell.sequence < 0) return centred(g, [state.connection === "offline" ? "Can't reach T3" : "Connecting to T3"]);
  const n = workingThreads(state.shell).length;
  const working = n === 0 ? "No agents working" : n === 1 ? "1 agent working" : `${n} agents working`;
  return centred(g, [waiting ? "End of the deck" : "All clear", "", working]);
}

/**
 * Holds the card on screen while the deck changes under it: the first card once the shell is
 * in, then whichever card the operator swiped to. Nothing is held while the deck is empty, so the
 * first card to arrive takes the screen from All clear.
 */
function hold(state: State, s: Home): Step {
  const { cards, index } = shown(state, s);
  const at = state.shell.sequence < 0 || cards.length === 0 ? undefined : { threadId: cards[index]?.id ?? null, index };
  const same = at?.threadId === s.at?.threadId && at?.index === s.at?.index;
  return { state: same ? state : replace(state, { kind: "home", ...(at && { at }) }), effects: [] };
}

/** The stop `by` swipes on, round the deck: the cards, then the base card, then the first card again. */
const round = (cards: ThreadShell[], index: number, by: number): number => (index + by + cards.length + 1) % (cards.length + 1);

function swipe(state: State, s: Home, by: number): Step {
  const { cards, index } = shown(state, s);
  if (!cards.length) return { state, effects: [] };
  const next = round(cards, index, by);
  return { state: replace(state, { kind: "home", at: { threadId: cards[next]?.id ?? null, index: next } }), effects: [] };
}

export const home: ScreenModule<Home> = {
  view(state, s): Page {
    const { cards, index } = shown(state, s);
    const t = cards[index];
    const where = t ? `${index + 1}/${cards.length}  ${stopped(t, state.now)}` : cards.length ? `${cards.length} waiting` : "Now";
    return {
      strip: { text: where, aside: state.connection === "live" ? machineOf(t) : CONNECTION[state.connection] },
      body: { kind: "text", text: t ? face(state, t) : baseFace(state, cards.length) },
    };
  },

  update(state, s, msg) {
    if (msg.type === "scroll") return swipe(state, s, msg.edge === "bottom" ? 1 : -1);
    // A tap with a target came from a list that has since closed, so it does not belong here.
    if (msg.type === "tap" && !msg.target) {
      const { cards, index } = shown(state, s);
      const t = cards[index];
      return { state: push(state, t ? { kind: "card", threadId: t.id } : { kind: "base" }), effects: [] };
    }
    if (msg.type === "double" || msg.type === "hold.start") return;
    return hold(state, s);
  },

  /** A card's own thread, or T-3PO from the base card. */
  talksTo(state, s) {
    const { cards, index } = shown(state, s);
    const t = cards[index];
    return t ? talkTo(state, t.id) : { kind: "t3po" };
  },

  /** The clock for the card's age and snoozes that end, and one read per stop of the card's reply and the next card's, so a swipe lands on a reply. */
  wants(state, s) {
    const { cards, index } = shown(state, s);
    const t = cards[index];
    const unread = (c: ThreadShell | undefined): Effect[] =>
      c && state.connection === "live" && state.reads.get(c.id) !== stoppedAt(c) ? [{ type: "t3.read", threadId: c.id, stop: stoppedAt(c) }] : [];
    const read = [...unread(t), ...unread(cards[round(cards, index, 1)])];
    // The card's suggestion is in hand before its menu opens, so the menu never grows a row late.
    // Its digest replaces the reply's first lines when it comes; nothing waits for it.
    return [{ type: "clock" }, ...read, ...(t ? [wantSuggestion(t.id), wantDigest(t)] : [])];
  },
};
