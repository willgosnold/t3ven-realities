// The thread feed: a pure reducer over decoded thread stream items.
import type {
  Delivery,
  FeedReply,
  LastTurn,
  MessageRecord,
  PendingRequest,
  PromptRecord,
  RequestRecord,
  RunRecord,
  ThreadFeed,
  ThreadId,
  ThreadItem,
  ThreadStatus,
  ToolRecord,
} from "./types.ts";

/** Ticker lines the feed keeps. The Thread screen shows four or five. */
export const ACTIVITY_LIMIT = 8;
const PROMPT_LIMIT = 20;

/** The subscribe options that keep a long thread small: a bounded window, compact bodies, text deltas. */
export const THREAD_FEED_OPTIONS = {
  requestCompletionMarker: true,
  acceptBoundedSnapshot: true,
  acceptDeferredWork: true,
  acceptDeferredTurns: true,
  acceptCompactTurnItems: true,
  acceptCompactItemBodies: true,
  acceptPrunedOffWindowMessages: true,
  acceptTextDeltas: true,
} as const;

/** The same window over HTTP, for one-shot reads. */
export const BOUNDED_QUERY =
  "deferWork=1&deferTurns=1&compactTurnItems=1&compactItemBodies=1&pruneOffWindowMessages=1";

export function emptyFeed(threadId: ThreadId): ThreadFeed {
  return {
    threadId,
    sequence: 0,
    synchronized: false,
    status: "idle",
    activeRunId: null,
    queued: 0,
    activity: [],
    reply: null,
    pending: null,
    records: { runs: [], requests: [], prompts: [], tools: [] },
  };
}

const ACTIVE: ReadonlySet<ThreadStatus> = new Set(["preparing", "starting", "running", "waiting"]);

const upsert = <T extends { id: string }>(list: T[], next: T): T[] => {
  const i = list.findIndex((x) => x.id === next.id);
  return i < 0 ? [...list, next] : list.map((x, j) => (j === i ? next : x));
};

const keepTools = (tools: ToolRecord[]): ToolRecord[] =>
  [...tools].sort((a, b) => a.ordinal - b.ordinal).slice(-ACTIVITY_LIMIT);

function withPrompt(prompts: PromptRecord[], next: PromptRecord): PromptRecord[] {
  return [...prompts.filter((p) => p.requestId !== next.requestId), next].slice(-PROMPT_LIMIT);
}

function withRequest(f: ThreadFeed, request: RequestRecord): ThreadFeed["records"] {
  const r = f.records;
  if (request.pending) return { ...r, requests: upsert(r.requests, request) };
  return {
    ...r,
    requests: r.requests.filter((x) => x.id !== request.id),
    prompts: r.prompts.filter((p) => p.requestId !== request.id),
  };
}

const toReply = (m: MessageRecord): FeedReply => ({ messageId: m.id, text: m.text, streaming: m.streaming, createdAt: m.createdAt, ...(m.imported && { imported: true as const }) });

/**
 * Whether `a` is older than `b`. History imported with a moved thread is older than any reply a run
 * here wrote: its times come from another machine's clock, which may run ahead of this one's.
 */
const older = (a: { createdAt: string; imported?: boolean }, b: { createdAt: string; imported?: boolean }): boolean =>
  !!a.imported !== !!b.imported ? !!a.imported : a.createdAt < b.createdAt;

function latestAssistant(messages: MessageRecord[]): FeedReply | null {
  let best: MessageRecord | null = null;
  for (const m of messages) if (m.role === "assistant" && (!best || !older(m, best))) best = m;
  return best && toReply(best);
}

function withMessage(reply: FeedReply | null, m: MessageRecord): FeedReply | null {
  if (m.role !== "assistant") return reply;
  if (reply && reply.messageId !== m.id && older(m, reply)) return reply;
  return toReply(m);
}

function withDelta(reply: FeedReply | null, d: Extract<ThreadItem, { kind: "delta" }>): FeedReply | null {
  // A delta continues a message the feed already holds. One past its end means a gap; the next
  // message.updated or snapshot repairs it.
  if (!reply || reply.messageId !== d.messageId || d.offset > reply.text.length) return reply;
  return { ...reply, text: reply.text.slice(0, d.offset) + d.chunk, streaming: !d.done };
}

function apply(f: ThreadFeed, item: ThreadItem): ThreadFeed {
  switch (item.kind) {
    case "synchronized":
      return { ...f, synchronized: true };
    case "snapshot": {
      const prompts = item.turns.flatMap((t) => (t.kind === "tool" ? [] : [t]));
      const pending = item.requests.filter((r) => r.pending);
      return {
        ...f,
        sequence: item.sequence,
        synchronized: false,
        reply: latestAssistant(item.messages),
        records: {
          runs: item.runs,
          requests: pending,
          prompts: prompts.filter((p) => pending.some((r) => r.id === p.requestId)).slice(-PROMPT_LIMIT),
          tools: keepTools(item.turns.flatMap((t) => (t.kind === "tool" ? [t] : []))),
        },
      };
    }
    case "run":
      return { ...f, sequence: item.sequence, records: { ...f.records, runs: upsert(f.records.runs, item.run) } };
    case "message":
      return { ...f, sequence: item.sequence, reply: withMessage(f.reply, item.message) };
    case "delta":
      return { ...f, sequence: item.sequence, reply: withDelta(f.reply, item) };
    case "request":
      return { ...f, sequence: item.sequence, records: withRequest(f, item.request) };
    case "turn": {
      const t = item.turn;
      const r = f.records;
      if (t.kind !== "tool") return { ...f, sequence: item.sequence, records: { ...r, prompts: withPrompt(r.prompts, t) } };
      const { kind: _, ...tool } = t;
      return { ...f, sequence: item.sequence, records: { ...r, tools: keepTools(upsert(r.tools, tool)) } };
    }
    case "skip":
      return { ...f, sequence: item.sequence };
  }
}

/** The active run's status; else the latest run that left the queue; else queued or idle. */
function runState(runs: RunRecord[]): Pick<ThreadFeed, "status" | "activeRunId" | "queued"> {
  let active: RunRecord | null = null;
  let latest: RunRecord | null = null;
  let queued = 0;
  for (const run of runs) {
    if (run.status === "queued") queued++;
    else if (!latest || run.ordinal > latest.ordinal) latest = run;
    if (ACTIVE.has(run.status) && (!active || run.ordinal > active.ordinal)) active = run;
  }
  if (active) return { status: active.status, activeRunId: active.id, queued };
  return { status: latest?.status ?? (queued ? "queued" : "idle"), activeRunId: null, queued };
}

const APPROVAL_KINDS: ReadonlySet<string> = new Set(["command", "file-read", "file-change", "permission"]);

function pendingRequest(records: ThreadFeed["records"]): PendingRequest | null {
  const request = [...records.requests].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  if (!request) return null;
  const prompt = records.prompts.find((p) => p.requestId === request.id);
  if (request.kind === "user_input" && prompt?.kind === "question") {
    return { kind: "question", id: request.id, questions: prompt.questions };
  }
  if (!APPROVAL_KINDS.has(request.kind)) return { kind: "other", id: request.id, requestKind: request.kind };
  const tool = request.nativeId ? records.tools.find((t) => t.nativeId === request.nativeId) : undefined;
  const approval = prompt?.kind === "approval" ? prompt : null;
  return {
    kind: "approval",
    id: request.id,
    requestKind: request.kind as Extract<PendingRequest, { kind: "approval" }>["requestKind"],
    command: tool?.command ?? null,
    file: tool?.file ?? null,
    preview: tool?.preview ?? [],
    prompt: approval?.prompt ?? null,
    decisions: approval?.decisions ?? ["accept", "acceptForSession", "decline"],
  };
}

/** Folds stream items into the feed. Pure: the same items give the same feed. */
export function applyThreadItems(feed: ThreadFeed, items: ThreadItem[]): ThreadFeed {
  if (items.length === 0) return feed;
  const next = items.reduce(apply, feed);
  return {
    ...next,
    ...runState(next.records.runs),
    activity: next.records.tools.map((t) => t.activity),
    pending: pendingRequest(next.records),
  };
}

/** The latest run that left the queue in a snapshot, with its request and the reply after it. */
export function lastTurn(snapshot: ThreadItem | null): LastTurn | null {
  if (snapshot?.kind !== "snapshot") return null;
  const run = snapshot.runs.filter((r) => r.status !== "queued").sort((a, b) => b.ordinal - a.ordinal)[0];
  if (!run) return null;
  const asked = snapshot.messages.find((m) => m.id === run.userMessageId);
  const replies = snapshot.messages.filter((m) => m.role === "assistant" && !m.streaming && (!asked || m.createdAt >= asked.createdAt));
  const reply = replies.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
  return { runId: run.id, status: run.status, request: asked?.text ?? null, reply: reply?.text ?? null };
}

/** How the server took a message this client sent, once the feed has seen it. */
export function deliveryOf(feed: ThreadFeed, messageId: string): Delivery | null {
  const item = feed.records.tools.find((t) => t.messageId === messageId);
  if (item?.delivery) return item.delivery;
  // A queued message shows only as its run until the run starts.
  const run = feed.records.runs.find((r) => r.userMessageId === messageId);
  return run?.status === "queued" ? "queued" : null;
}
