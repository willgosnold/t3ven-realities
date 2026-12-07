// Pure core of the notifier: shell stream in, alerts out, alert plus transcript in, push out.
import { applyShellItems, asciiOnly, emptyShell, stripMarkdown, type Shell } from "../src/hud/model.ts";
import type { ShellItem, ThreadId, ThreadShell } from "../src/t3/types.ts";

/** The three moments the operator wants to hear about, plus the rare approval. */
export type Moment = "finished" | "failed" | "asking" | "approval";

export interface Alert {
  threadId: ThreadId;
  moment: Moment;
  title: string;
  project: string;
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

/** Folds shell items into the watch and returns the alerts they raise for top-level threads. */
export function step(watch: Watch, items: readonly ShellItem[], only = ""): { watch: Watch; alerts: Alert[] } {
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
    const project = shell.projects.get(next.projectId)?.title ?? "";
    alerts.push({ threadId: next.id, moment: m.moment, title: next.title, project, key });
  }
  return { watch: { shell, seeded, sent }, alerts };
}

// ------------------------------------------------------------------ text

/** What the push says about the thread, read from its transcript. */
export interface Said {
  reply: string | null;
  question: string | null;
}

const HUD_LINES = 4;

/** The reply's `HUD:` block when it has one, else its first line. Plain ASCII, at most four lines. */
export function glance(reply: string): string {
  const lines = stripMarkdown(reply).split("\n").map((l) => asciiOnly(l).trim());
  const start = lines.findIndex((l) => /^HUD:/i.test(l));
  if (start >= 0) {
    const first = lines[start]!.replace(/^HUD:\s*/i, "");
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((l) => l === "");
    const block = [first, ...(end < 0 ? rest : rest.slice(0, end))].filter(Boolean);
    if (block.length) return block.slice(0, HUD_LINES).join("\n");
  }
  return lines.find(Boolean) ?? "";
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

/** One alert as the push the phone shows. The title leads with the HUD glyph. */
export function compose(alert: Alert, said: Said): Push {
  const name = asciiOnly(alert.title).replace(/\s+/g, " ").trim();
  const project = asciiOnly(alert.project).trim();
  const title = clip(`${GLYPH[alert.moment]} ${project ? `${project}: ` : ""}${name}`, TITLE_MAX);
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

// ------------------------------------------------------------------ transcript

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Newest assistant text and newest open question in a `/transcript` body. */
export function decodeSaid(body: unknown): Said {
  const entries = isObj(body) && Array.isArray(body.items) ? body.items : [];
  let reply: string | null = null;
  let question: string | null = null;
  for (let i = entries.length - 1; i >= 0 && (reply === null || question === null); i--) {
    const entry = entries[i];
    const item = isObj(entry) && isObj(entry.item) ? entry.item : null;
    if (!item) continue;
    if (reply === null && item.type === "assistant_message" && typeof item.text === "string" && item.text.trim()) {
      reply = item.text;
    }
    if (question === null && item.type === "user_input_request" && Array.isArray(item.questions)) {
      const q = item.questions.find(isObj);
      if (q && typeof q.question === "string") question = q.question;
    }
  }
  return { reply, question };
}
