// The phone's view of T3: the deck the glasses show on Now, as plain JSON. Pure, no network.
import { digestLines, type Digest } from "../src/digest/digest.ts";
import { attention, deck, shortProject, stoppedAt, workingThreads, type Shell } from "../src/hud/shell.ts";
import { asciiLine, stripMarkdown } from "../src/hud/text.ts";
import { suggestionFor } from "../src/t3/suggestion.ts";
import type { ConnectionStatus, Question, Suggestion, ThreadFeed, ThreadId, ThreadShell } from "../src/t3/types.ts";
import { extractHud, HUD_MAX_LINES } from "../src/t3/old-hud.ts";

/** Why the card waits, in deck order: a question, an approval, a failure, an unseen finish, a seen one. */
export type CardKind = "asking" | "approval" | "failed" | "finished" | "seen";

const KIND: Record<string, CardKind> = { "?": "asking", "!": "approval", x: "failed", "+": "finished", " ": "seen" };

export interface Card {
  id: ThreadId;
  /** The project as the glasses name it, or null for T-3PO and unknown projects. */
  project: string | null;
  /** The machine the thread lives on, as every card on the glasses names it; null only for a shell no machine was merged into. */
  machine: string | null;
  title: string;
  kind: CardKind;
  /** The HUD glyph: `?`, `!`, `x`, `+`, or empty for a seen finish. */
  glyph: string;
  /** What happened, at most four ASCII lines: the question, the error, the turn's digest, else the reply's first lines. */
  lines: string[];
  /** T3 Code's suggested next message, while it still applies. */
  suggestion: string | null;
  /** When the thread stopped to wait for the operator. */
  stoppedAt: string;
}

export interface Deck {
  version: 1;
  cards: Card[];
  /** Threads at work, which have no card. */
  working: number;
  /** The gateway's own link to T3. */
  t3: ConnectionStatus;
}

/** What the gateway knows about one thread's latest stop: the stop it read, and the feed, or null if the read failed. */
export interface Read {
  at: string;
  feed: ThreadFeed | null;
}

export interface View {
  shell: Shell;
  reads: ReadonlyMap<ThreadId, Read>;
  suggestions: ReadonlyMap<ThreadId, Suggestion | null>;
  /** The digest service's latest digest of each card, where it sent one. */
  digests: ReadonlyMap<ThreadId, Digest>;
  status: ConnectionStatus;
}

const LINE_MAX = 120;
const clip = (s: string) => (s.length <= LINE_MAX ? s : s.slice(0, LINE_MAX - 3).trimEnd() + "...");

/** An old reply's `HUD:` lines, else its first lines of prose. */
export function replyLines(reply: string): string[] {
  const { hud, body } = extractHud(reply);
  const lines = hud ?? stripMarkdown(body).split("\n");
  return lines.map(asciiLine).filter(Boolean).slice(0, HUD_MAX_LINES);
}

function questionLines(questions: readonly Question[]): string[] {
  const q = questions[0];
  if (!q) return [];
  return [asciiLine(q.question), ...q.options.map((o) => `- ${asciiLine(o.label)}`)];
}

function outcome(t: ThreadShell, kind: CardKind, feed: ThreadFeed | null, digest: readonly string[] | null): string[] {
  const pending = feed?.pending;
  if (kind === "asking" && pending?.kind === "question") return questionLines(pending.questions).slice(0, HUD_MAX_LINES).map(clip);
  if (kind === "approval") {
    const what = pending?.kind === "approval" ? (pending.command ?? pending.file ?? pending.prompt) : null;
    return [`Waiting for an approval${what ? `: ${asciiLine(what)}` : "."}`].map(clip);
  }
  const failed = kind === "failed" ? [t.lastError ? `Failed: ${asciiLine(t.lastError)}` : "Failed."] : [];
  const reply = digest ?? (feed?.reply ? replyLines(feed.reply.text) : []);
  return [...failed, ...reply].slice(0, HUD_MAX_LINES).map(clip);
}

/** Every thread waiting for the operator, in the glasses' deck order. */
export const waiting = (shell: Shell, now: number): ThreadShell[] => deck({ shell, now, away: new Set() });

/**
 * The deck as the phone gets it. A card joins once the gateway has read its thread's latest stop,
 * so the first notification already says what happened.
 */
export function deckOf(view: View, now: number): Deck {
  const cards = waiting(view.shell, now).flatMap((t): Card[] => {
    const read = view.reads.get(t.id);
    if (read?.at !== stoppedAt(t)) return [];
    const kind = KIND[attention(t).glyph] ?? "seen";
    return [
      {
        id: t.id,
        project: shortProject(view.shell, t),
        machine: t.machine?.label ?? null,
        title: asciiLine(t.title),
        kind,
        glyph: attention(t).glyph.trim(),
        lines: outcome(t, kind, read.feed, digestLines(t, view.digests.get(t.id))),
        suggestion: suggestionFor(t, view.suggestions.get(t.id)),
        stoppedAt: stoppedAt(t),
      },
    ];
  });
  return { version: 1, cards, working: workingThreads(view.shell).length, t3: view.status };
}

/**
 * The answer to send for words spoken at a question: an option's value when the words name it,
 * else the words themselves. An error when the question cannot take them.
 */
export function resolveAnswer(questions: readonly Question[], text: string): { answers: Record<string, string> } | { error: string } {
  if (questions.length !== 1) return { error: `this request asks ${questions.length} questions; answer it in T3 Code` };
  const q = questions[0]!;
  const said = text.trim().toLowerCase().replace(/[.!]+$/, "");
  const option = q.options.find((o) => o.label.trim().toLowerCase() === said);
  if (option) return { answers: { [q.id]: option.value } };
  if (!q.allowCustomAnswer && q.options.length) return { error: `pick one of: ${q.options.map((o) => o.label).join(", ")}` };
  return { answers: { [q.id]: text.trim() } };
}
