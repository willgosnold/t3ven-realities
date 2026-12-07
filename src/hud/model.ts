// Pure HUD model: no SDK, no network. Shell state in, PageSpec out, input in, effects out.
import type {
  ApprovalDecision,
  ConnectionStatus,
  ProjectId,
  ProjectShell,
  Reply,
  RuntimeRequestId,
  ShellItem,
  ThreadId,
  ThreadShell,
} from "../t3/types.ts";

export const MAX_ROWS = 19; // list max is 20; the 20th slot is the connection header
export const MAX_ITEM_BYTES = 63;
export const MAX_TEXT_CHARS = 1000;

export interface Shell {
  /** Sequence of the last authoritative snapshot. Events at or below it are stale. */
  sequence: number;
  threads: Map<ThreadId, ThreadShell>;
  projects: Map<ProjectId, ProjectShell>;
}

export type Screen =
  | { kind: "list" }
  | { kind: "thread"; threadId: ThreadId }
  | { kind: "approve"; threadId: ThreadId; requestId: RuntimeRequestId };

/** A fetched reply, tagged with the thread's `updatedAt` it was read at. */
export interface ReplyEntry {
  at: string;
  reply: Reply | null;
}

export interface Hud {
  shell: Shell;
  screen: Screen;
  connection: ConnectionStatus;
  replies: Map<ThreadId, ReplyEntry>;
}

export type PageSpec =
  | { kind: "list"; name: string; items: string[]; targets: (ThreadId | null)[] }
  | { kind: "text"; name: string; content: string };

export type Input = { type: "click"; index: number } | { type: "double" };

export type Effect =
  | { type: "respond"; threadId: ThreadId; requestId: RuntimeRequestId; decision: ApprovalDecision }
  | { type: "exit" };

export const emptyShell = (): Shell => ({ sequence: -1, threads: new Map(), projects: new Map() });

export const initialHud = (): Hud => ({
  shell: emptyShell(),
  screen: { kind: "list" },
  connection: "connecting",
  replies: new Map(),
});

/** The thread on screen whose reply is missing or older than the thread, if any. */
export function replyNeeded(input: Hud): { threadId: ThreadId; at: string } | null {
  const hud = reconcile(input);
  if (hud.screen.kind === "list") return null;
  const thread = hud.shell.threads.get(hud.screen.threadId)!;
  return hud.replies.get(thread.id)?.at === thread.updatedAt ? null : { threadId: thread.id, at: thread.updatedAt };
}

export function withReply(hud: Hud, threadId: ThreadId, entry: ReplyEntry): Hud {
  return { ...hud, replies: new Map(hud.replies).set(threadId, entry) };
}

// ---------------------------------------------------------------- shell merge

export function applyShellItems(shell: Shell, items: readonly ShellItem[]): Shell {
  let next = shell;
  for (const item of items) next = applyOne(next, item);
  return next;
}

function applyOne(shell: Shell, item: ShellItem): Shell {
  switch (item.kind) {
    case "synchronized":
      return shell;
    case "snapshot":
      if (item.enrichment) {
        return { ...shell, projects: new Map(item.projects.map((p) => [p.id, p])) };
      }
      return {
        sequence: item.snapshotSequence,
        threads: new Map(item.threads.map((t) => [t.id, t])),
        projects: new Map(item.projects.map((p) => [p.id, p])),
      };
    case "project.updated":
      if (item.sequence <= shell.sequence) return shell;
      return { ...shell, projects: new Map(shell.projects).set(item.project.id, item.project) };
    case "project.removed": {
      if (item.sequence <= shell.sequence) return shell;
      const projects = new Map(shell.projects);
      projects.delete(item.projectId);
      return { ...shell, projects };
    }
    case "thread.updated": {
      if (item.sequence <= shell.sequence) return shell;
      const threads = new Map(shell.threads);
      if (item.location === "archive") threads.delete(item.thread.id);
      else threads.set(item.thread.id, item.thread);
      return { ...shell, threads };
    }
    case "thread.removed": {
      if (item.sequence <= shell.sequence) return shell;
      const threads = new Map(shell.threads);
      threads.delete(item.threadId);
      return { ...shell, threads };
    }
  }
}

// ------------------------------------------------------------------ thread classification

const APPROVAL_KINDS = new Set(["command", "file-read", "file-change", "mcp-elicitation", "permission"]);
const BUSY = new Set(["preparing", "queued", "starting", "running", "waiting"]);

/** The pending request the user can allow or deny, if any. */
export function pendingApproval(t: ThreadShell): { id: RuntimeRequestId; kind: string } | null {
  const r = t.pendingRuntimeRequest;
  return r && APPROVAL_KINDS.has(r.kind) ? { id: r.id, kind: r.kind } : null;
}

const hasQuestion = (t: ThreadShell) => t.pendingRuntimeRequest?.kind === "user_input";

function isSettled(t: ThreadShell): boolean {
  if (t.settledOverride === "settled") return true;
  return t.settledOverride !== "active" && t.settledAt !== null;
}

type Attention = 0 | 1 | 2 | 3 | 4;
const PREFIX = ["! ", "? ", "> ", "x ", "  "] as const;

function attention(t: ThreadShell): Attention {
  if (pendingApproval(t)) return 0;
  if (hasQuestion(t)) return 1;
  if (BUSY.has(t.status)) return 2;
  if (t.status === "failed") return 3;
  return 4;
}

export interface ThreadRow {
  threadId: ThreadId;
  label: string;
}

export function threadRows(shell: Shell): ThreadRow[] {
  return [...shell.threads.values()]
    .filter((t) => t.archivedAt === null && t.parentThreadId === null && !isSettled(t))
    .map((t) => ({ t, rank: attention(t) }))
    .sort((a, b) => a.rank - b.rank || b.t.updatedAt.localeCompare(a.t.updatedAt))
    .slice(0, MAX_ROWS)
    .map(({ t, rank }) => ({ threadId: t.id, label: truncateBytes(PREFIX[rank] + asciiLine(t.title)) }));
}

// ------------------------------------------------------------------ text helpers

const ASCII_MAP: Record<string, string> = {
  "‘": "'", "’": "'", "“": '"', "”": '"',
  "–": "-", "—": "-", "…": "...", " ": " ", "•": "-",
};

/** HUD font is unverified for unicode: fold to printable ASCII. */
export function asciiOnly(s: string): string {
  return s
    .replace(/[‘’“”–—… •]/g, (c) => ASCII_MAP[c] ?? "?")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\n\x20-\x7e]/g, "?");
}

const asciiLine = (s: string) => asciiOnly(s).replace(/\s+/g, " ").trim();

/** Truncate to at most `max` bytes. Input is ASCII after asciiLine, so bytes equal chars. */
export function truncateBytes(s: string, max = MAX_ITEM_BYTES): string {
  const clean = asciiOnly(s).replace(/\n/g, " ");
  return clean.length <= max ? clean : clean.slice(0, max);
}

export function stripMarkdown(md: string): string {
  return md
    .replace(/\r\n?/g, "\n")
    .replace(/^ {0,3}(```|~~~).*(\n|$)/gm, "") // fence lines, keep the code
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^ {0,3}#{1,6}\s+/gm, "")
    .replace(/^ {0,3}>\s?/gm, "")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/\*+/g, "")
    .replace(/`+/g, "")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function fit(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - 3)).trimEnd() + "...";
}

// ------------------------------------------------------------------ render

const APPROVE_ITEMS = ["Allow", "Allow for session", "Deny"] as const;
const APPROVE_DECISIONS: readonly ApprovalDecision[] = ["accept", "acceptForSession", "decline"];

const HEADERS: Record<ConnectionStatus, string | null> = {
  live: null,
  connecting: "-- connecting... --",
  offline: "-- offline, retrying --",
};

const EMPTY_ROW = "(no active threads)";

/** The list screen. `targets[i]` is the thread behind `items[i]`; header and placeholder rows have none. */
function listPage(hud: Hud): PageSpec & { kind: "list" } {
  const rows = threadRows(hud.shell);
  const header = HEADERS[hud.connection];
  const body = rows.length ? rows : [{ threadId: null, label: EMPTY_ROW }];
  const all = header ? [{ threadId: null, label: header }, ...body] : body;
  return { kind: "list", name: "threads", items: all.map((r) => r.label), targets: all.map((r) => r.threadId) };
}

/** Falls back to the nearest valid screen when a thread or approval has vanished. */
export function reconcile(hud: Hud): Hud {
  const s = hud.screen;
  if (s.kind === "list") return hud;
  const thread = hud.shell.threads.get(s.threadId);
  if (!thread) return { ...hud, screen: { kind: "list" } };
  if (s.kind === "approve" && pendingApproval(thread)?.id !== s.requestId) {
    return { ...hud, screen: { kind: "thread", threadId: s.threadId } };
  }
  return hud;
}

export function render(input: Hud): PageSpec {
  const hud = reconcile(input);
  const s = hud.screen;
  if (s.kind === "list") return listPage(hud);

  const thread = hud.shell.threads.get(s.threadId)!;
  if (s.kind === "approve") {
    const kind = pendingApproval(thread)?.kind ?? "";
    return {
      kind: "list",
      name: truncateBytes(`ok ${kind}`, 16),
      items: [...APPROVE_ITEMS],
      targets: APPROVE_ITEMS.map(() => null),
    };
  }
  return { kind: "text", name: "thread", content: threadText(hud.shell, thread, hud.replies.get(thread.id)) };
}

function threadText(shell: Shell, t: ThreadShell, entry: ReplyEntry | undefined): string {
  const approval = pendingApproval(t);
  const project = shell.projects.get(t.projectId)?.title;
  const head = [
    fit(asciiLine(t.title), 80),
    [t.status, project && asciiLine(project)].filter(Boolean).join(" | "),
    approval ? `! approval needed: ${approval.kind}` : hasQuestion(t) ? "? asking you a question" : "",
  ]
    .filter(Boolean)
    .join("\n");
  const footer = approval ? "[tap: approve] [2x: back]" : "[2x: back]";

  const msg = entry?.reply;
  const body = msg
    ? (msg.role === "assistant" ? "" : "[you] ") + asciiOnly(stripMarkdown(msg.text))
    : t.lastError
      ? `error: ${asciiOnly(t.lastError)}`
      : entry
        ? "(no messages yet)"
        : "(loading...)";

  const budget = MAX_TEXT_CHARS - head.length - footer.length - 4; // two blank-line separators
  return `${head}\n\n${fit(body, budget)}\n\n${footer}`;
}

// ------------------------------------------------------------------ input

/**
 * `shown` is the page on the glasses when the input happened. A list click resolves against it,
 * not against the current rows, so a reorder between paint and tap never opens the wrong thread.
 */
export function onInput(input: Hud, event: Input, shown: PageSpec = render(input)): { hud: Hud; effects: Effect[] } {
  const hud = reconcile(input);
  const s = hud.screen;
  const go = (screen: Screen, effects: Effect[] = []) => ({ hud: { ...hud, screen }, effects });
  const stay = { hud, effects: [] as Effect[] };

  if (s.kind === "list") {
    if (event.type === "double") return { hud, effects: [{ type: "exit" }] };
    const threadId = shown.kind === "list" ? shown.targets[event.index] : undefined;
    return threadId && hud.shell.threads.has(threadId) ? go({ kind: "thread", threadId }) : stay;
  }

  if (event.type === "double") {
    return go(s.kind === "approve" ? { kind: "thread", threadId: s.threadId } : { kind: "list" });
  }

  if (s.kind === "thread") {
    const approval = pendingApproval(hud.shell.threads.get(s.threadId)!);
    return approval ? go({ kind: "approve", threadId: s.threadId, requestId: approval.id }) : stay;
  }

  const decision = APPROVE_DECISIONS[event.index];
  if (!decision) return stay;
  return go({ kind: "thread", threadId: s.threadId }, [
    { type: "respond", threadId: s.threadId, requestId: s.requestId, decision },
  ]);
}
