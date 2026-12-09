// Pure core of the notifier: each machine's shell stream in, alerts out, alert plus thread feed in,
// push out. A push names the thread's machine, whichever it is.
import { applyShellItems, emptyShell, threadName, waits, type Shell } from "../src/hud/shell.ts";
import { asciiLine, asciiOnly, stripMarkdown } from "../src/hud/text.ts";
import { HOME_MACHINE, type Machine, type MachineId, type ShellItem, type ThreadFeed, type ThreadId, type ThreadShell } from "../src/t3/types.ts";
import { extractHud, HUD_MAX_LINES } from "../src/t3/old-hud.ts";

/** The three moments the operator wants to hear about, plus the rare approval. */
export type Moment = "finished" | "failed" | "asking" | "approval";

export interface Alert {
  threadId: ThreadId;
  moment: Moment;
  /** `project: title`, as the HUD names threads. */
  name: string;
  /** Where the thread runs. Absent: a shell no machine named, as in tests. */
  machine?: Machine;
  /** Same alert, same key, so a replayed stream never pushes twice. */
  key: string;
}

export interface Watch {
  shell: Shell;
  /** False until the first full snapshot. That snapshot seeds state and alerts nothing. */
  seeded: boolean;
  sent: ReadonlySet<string>;
}

export const initialWatch = (): Watch => ({ shell: emptyShell(), seeded: false, sent: new Set() });

const GLYPH: Record<Moment, string> = { finished: "+", failed: "x", asking: "?", approval: "!" };

function moment(prev: ThreadShell | undefined, next: ThreadShell): { moment: Moment; at: string } | null {
  const request = next.pendingRuntimeRequest;
  if (request && request.id !== prev?.pendingRuntimeRequest?.id) {
    return { moment: request.kind === "user_input" ? "asking" : "approval", at: request.id };
  }
  if (prev?.status === next.status) return null;
  if (next.status === "completed") return { moment: "finished", at: next.updatedAt };
  if (next.status === "failed") return { moment: "failed", at: next.updatedAt };
  return null;
}

/** Folds one machine's shell items into its watch and returns the alerts they raise for top-level threads. */
export function step(watch: Watch, items: readonly ShellItem[], only = "", machine?: Machine): { watch: Watch; alerts: Alert[] } {
  const shell = applyShellItems(watch.shell, items);
  const seeded = watch.seeded || items.some((i) => i.kind === "snapshot" && !i.enrichment);
  if (!watch.seeded) return { watch: { ...watch, shell, seeded }, alerts: [] };

  const sent = new Set(watch.sent);
  const alerts: Alert[] = [];
  for (const next of shell.threads.values()) {
    if (next.parentThreadId !== null || !next.title.startsWith(only)) continue;
    const m = moment(watch.shell.threads.get(next.id), next);
    if (!m) continue;
    const key = `${next.id}:${m.moment}:${m.at}`;
    if (sent.has(key)) continue;
    sent.add(key);
    alerts.push({ threadId: next.id, moment: m.moment, name: threadName(shell, next), key, ...(machine && { machine }) });
  }
  return { watch: { shell, seeded, sent }, alerts };
}

// ------------------------------------------------------------------ text

/** What the push says about the thread: its latest reply and its open question, if any. */
export interface Said {
  reply: string | null;
  question: string | null;
}

export function said(feed: ThreadFeed): Said {
  const pending = feed.pending;
  return {
    reply: feed.reply?.text ?? null,
    question: pending?.kind === "question" ? (pending.questions[0]?.question ?? null) : null,
  };
}

/** The reply's `HUD:` lines when it has them, else its first line. Plain ASCII, at most four lines. */
export function glance(reply: string): string {
  const { hud, body } = extractHud(reply);
  if (hud) return hud.slice(0, HUD_MAX_LINES).join("\n");
  return stripMarkdown(body).split("\n").map((l) => asciiOnly(l).trim()).find(Boolean) ?? "";
}

export interface Push {
  title: string;
  message: string;
  tags: string[];
  priority: 3 | 4;
}

const FALLBACK: Record<Moment, string> = {
  finished: "Finished.",
  failed: "Failed.",
  asking: "Asking you a question.",
  approval: "Waiting for an approval.",
};

const TITLE_MAX = 60;
const MESSAGE_MAX = 240;

const clip = (s: string, max: number) => (s.length <= max ? s : s.slice(0, max - 3).trimEnd() + "...");

/**
 * One alert as the push the phone shows. The title leads with the HUD glyph and ends with the
 * machine, as a card's strip does: the name gives way first, so the machine always shows.
 */
export function compose(alert: Alert, said: Said): Push {
  const where = alert.machine?.label ? `  ${asciiLine(alert.machine.label).slice(0, 24)}` : "";
  const title = clip(`${GLYPH[alert.moment]} ${asciiLine(alert.name)}`, TITLE_MAX - where.length) + where;
  const text =
    alert.moment === "asking" && said.question
      ? asciiOnly(said.question).trim()
      : said.reply && alert.moment !== "approval"
        ? glance(said.reply)
        : "";
  const urgent = alert.moment === "asking" || alert.moment === "failed" || alert.moment === "approval";
  return {
    title,
    message: clip(text || FALLBACK[alert.moment], MESSAGE_MAX),
    tags: [alert.moment],
    priority: urgent ? 4 : 3,
  };
}

// ------------------------------------------------------------------ Even Hub notify outbox

/** One card for the Even app's notify poll. Even caps title at 100 and description at 1000 chars. */
export interface EvenEvent {
  id: string;
  title: string;
  description: string;
}

export interface Outbox {
  /** At most one alert per thread, its latest. */
  pending: readonly { key: string; threadId: ThreadId; machine: MachineId; push: Push }[];
  /** The event last returned and the keys it carried. Its id in `receivedIds` clears those keys. */
  offered: { id: string; keys: readonly string[] } | null;
}

export type EvenReply = { notification: { available: true } & EvenEvent } | { notification: { available: false } };

export const emptyOutbox = (): Outbox => ({ pending: [], offered: null });

/** Adds the alert. A thread's newer alert replaces its older one, so a card says where the thread is now. */
export function enqueue(outbox: Outbox, alert: Alert, push: Push): Outbox {
  const machine = alert.machine?.id ?? HOME_MACHINE;
  return { ...outbox, pending: [...outbox.pending.filter((p) => p.threadId !== alert.threadId || p.machine !== machine), { key: alert.key, threadId: alert.threadId, machine, push }] };
}

/**
 * Keeps the alerts whose thread still waits for the operator, as the deck on Now counts it, by the
 * shell of the thread's machine. One settled, archived, snoozed, moved or working again since its
 * alert is not news any more, so the glasses never hear about it, however long the Even app went
 * without polling. A machine asleep keeps the shell it last sent.
 */
export function still(outbox: Outbox, watches: ReadonlyMap<MachineId, Watch>, now: number): Outbox {
  const pending = outbox.pending.filter((p) => {
    const t = watches.get(p.machine)?.shell.threads.get(p.threadId);
    return t !== undefined && waits(t, now);
  });
  return pending.length === outbox.pending.length ? outbox : { ...outbox, pending };
}

/** The Even widget's line: how many alerts wait for the glasses. */
export const widget = (outbox: Outbox): string => (outbox.pending.length ? `${outbox.pending.length} to look at` : "All clear");

function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Answers one Even app poll: drop what it acknowledged, then offer everything left as one card. */
export function poll(outbox: Outbox, receivedIds: readonly string[]): { outbox: Outbox; reply: EvenReply } {
  const acked = outbox.offered && receivedIds.includes(outbox.offered.id) ? new Set(outbox.offered.keys) : new Set<string>();
  const pending = outbox.pending.filter((p) => !acked.has(p.key));
  if (!pending.length) return { outbox: { pending, offered: null }, reply: { notification: { available: false } } };

  const keys = pending.map((p) => p.key);
  const event: EvenEvent =
    pending.length === 1
      ? { id: "", title: pending[0]!.push.title, description: pending[0]!.push.message }
      : {
          id: "",
          title: `${pending.length} threads need a look`,
          description: pending.map((p) => `${p.push.title}\n${p.push.message.split("\n")[0]}`).join("\n"),
        };
  event.id = `t3ven-${fnv(keys.join("|"))}-${keys.length}`;
  event.title = clip(event.title, 100);
  event.description = clip(event.description, 1000);
  return { outbox: { pending, offered: { id: event.id, keys } }, reply: { notification: { available: true, ...event } } };
}
