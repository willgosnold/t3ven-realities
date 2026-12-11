// Decodes `orchestration.subscribeThread` stream values into ThreadItems. The boundary for the feed.
import type {
  ActivityState,
  Delivery,
  ApprovalDecision,
  HistoryPage,
  MessageRecord,
  Question,
  RequestRecord,
  RunRecord,
  Said,
  ThreadItem,
  ThreadStatus,
  TurnRecord,
} from "./types.ts";
import { withoutHudSuffix } from "./old-hud.ts";

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback);
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const num = (v: unknown): number => (typeof v === "number" ? v : 0);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

const LABEL_MAX = 48;
const PREVIEW_LINES = 4;

const ASCII: Record<string, string> = {
  "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-",
  "…": "...", " ": " ", "→": "->", "·": "-",
};

/** HUD text is ASCII. Known punctuation maps to its ASCII twin, anything else to `?`. */
export function toAscii(text: string): string {
  return text.replace(/[^\x20-\x7e\n]/g, (c) => (c === "\t" ? " " : (ASCII[c] ?? "?")));
}

const oneLine = (text: string): string => toAscii(text).replace(/\s+/g, " ").trim();
const clip = (text: string, max = LABEL_MAX): string => (text.length <= max ? text : `${text.slice(0, max - 3)}...`);

/** The last two segments of a path: `/repo/src/auth.ts` reads `src/auth.ts`. */
export function shortPath(path: string): string {
  return path.split("/").filter(Boolean).slice(-2).join("/") || path;
}

const SHELL_WRAPPER = /^(?:\/(?:usr\/)?bin\/)?(?:ba|z)?sh\s+-l?c\s+([\s\S]*)$/;

/** The command a person typed: no `bash -lc` wrapper, no outer quotes. */
export function commandText(input: string): string {
  let text = input.trim();
  const wrapped = SHELL_WRAPPER.exec(text);
  if (wrapped) {
    text = wrapped[1]!.trim();
    const q = text[0];
    if ((q === "'" || q === '"') && text.endsWith(q) && text.length > 1) text = text.slice(1, -1);
  }
  return text;
}

const shortenPaths = (text: string): string =>
  text.replace(/(^|\s)(\/(?:[^\s/]+\/)+[^\s/]+)/g, (_, lead: string, path: string) => lead + shortPath(path));

function itemState(item: Obj): ActivityState {
  switch (item.status) {
    case "completed":
      return item.outputIndicatesFailure === true || (typeof item.exitCode === "number" && item.exitCode !== 0)
        ? "failed"
        : "done";
    case "failed":
    case "cancelled":
    case "interrupted":
      return "failed";
    default:
      return "running";
  }
}

function firstStringValue(v: unknown): string {
  if (typeof v === "string") return v;
  if (isObj(v)) for (const x of Object.values(v)) if (typeof x === "string" && x.trim()) return x;
  return "";
}

const previewLines = (text: string): string[] =>
  toAscii(text).split("\n").filter((l) => l.trim()).slice(0, PREVIEW_LINES).map((l) => clip(l.trimEnd(), 64));

/** Each work item type's ticker label. Types not listed stay off the ticker. */
const LABELS: Record<string, (item: Obj) => string | null> = {
  command_execution: (i) => strOrNull(i.title) ?? `Run: ${oneLine(commandText(str(i.input)).split("\n")[0]!)}`,
  file_change: (i) => `Edit ${shortPath(str(i.fileName))}`,
  file_search: (i) => `Search: ${oneLine(str(i.pattern))}`,
  web_search: (i) => `Web: ${oneLine(str(arr(i.patterns)[0]))}`,
  dynamic_tool: (i) => {
    const title = strOrNull(i.title);
    if (title) return shortenPaths(oneLine(title));
    const name = str(i.toolName, "Tool").split(/[.:]/).at(-1)!;
    const arg = oneLine(firstStringValue(i.input));
    return arg ? `${name} ${shortenPaths(arg)}` : name;
  },
  subagent: (i) => `Agent: ${oneLine(strOrNull(i.title) ?? str(i.prompt))}`,
  error: (i) => `Error: ${oneLine(isObj(i.failure) ? str(i.failure.message) : "")}`,
  compaction: () => "Compacting context",
  user_message: (i) => (i.createdBy === "user" ? `You: ${oneLine(withoutHudSuffix(str(i.text)))}` : null),
};

const DELIVERIES: Record<string, Delivery> = {
  turn_start: "started",
  queued_turn: "queued",
  steer: "steered",
  promoted_queued_to_steer: "steered",
};

function decodeQuestion(v: unknown): Question | null {
  if (!isObj(v) || typeof v.id !== "string") return null;
  return {
    id: v.id,
    header: oneLine(str(v.header)),
    question: toAscii(str(v.question)),
    options: arr(v.options).flatMap((o) =>
      isObj(o) ? [{ label: oneLine(str(o.label)), value: str(o.value, str(o.label)), description: oneLine(str(o.description)) }] : [],
    ),
    multiSelect: v.multiSelect === true,
    allowCustomAnswer: v.allowCustomAnswer !== false,
  };
}

const DEFAULT_DECISIONS: ApprovalDecision[] = ["accept", "acceptForSession", "decline"];
const DECISIONS: ReadonlySet<string> = new Set(["accept", "acceptForSession", "acceptAlways", "decline", "cancel"]);

/** A turn item as the feed sees it, or null for items it ignores (messages, reasoning, checkpoints). */
export function decodeTurnItem(v: unknown): TurnRecord | null {
  if (!isObj(v) || typeof v.id !== "string") return null;
  const type = str(v.type);
  if (type === "approval_request") {
    const options = arr(v.options).flatMap((o) => (isObj(o) && DECISIONS.has(str(o.decision)) ? [o.decision as ApprovalDecision] : []));
    return {
      kind: "approval",
      requestId: str(v.requestId),
      prompt: strOrNull(v.prompt) && toAscii(str(v.prompt)),
      decisions: options.length ? options : DEFAULT_DECISIONS,
    };
  }
  if (type === "user_input_request") {
    return { kind: "question", requestId: str(v.requestId), questions: arr(v.questions).flatMap((q) => decodeQuestion(q) ?? []) };
  }
  const label = LABELS[type]?.(v);
  if (label == null) return null;
  const ref = isObj(v.nativeItemRef) ? strOrNull(v.nativeItemRef.nativeId) : null;
  const change = str(v.diffStr) || str(v.newStr);
  return {
    kind: "tool",
    id: v.id,
    ordinal: num(v.ordinal),
    nativeId: ref,
    activity: { id: v.id, label: clip(label), state: itemState(v) },
    command: type === "command_execution" ? toAscii(commandText(str(v.input))) : null,
    file: type === "file_change" ? str(v.fileName) : null,
    preview: type === "file_change" && change ? previewLines(change) : [],
    messageId: type === "user_message" ? strOrNull(v.messageId) : null,
    delivery: type === "user_message" ? (DELIVERIES[str(v.inputIntent)] ?? null) : null,
  };
}

/**
 * A message turn item as the conversation keeps it, or null for any other item. The operator's
 * own words lose an old `HUD:` suffix, as on the ticker.
 */
export function decodeSaid(v: unknown): Said | null {
  if (!isObj(v) || (v.type !== "user_message" && v.type !== "assistant_message")) return null;
  const id = strOrNull(v.messageId);
  if (!id) return null;
  const at = str(v.completedAt) || str(v.startedAt) || str(v.updatedAt) || str(v.createdAt);
  const runId = strOrNull(v.runId);
  if (v.type === "assistant_message") return { id, by: "agent", text: str(v.text), runId, at };
  return { id, by: v.createdBy === "user" ? "you" : "sent", text: withoutHudSuffix(str(v.text)), runId, at };
}

const RUN_STATUSES: ReadonlySet<string> = new Set([
  "preparing", "queued", "starting", "running", "waiting", "completed", "interrupted", "failed", "cancelled", "rolled_back",
]);

function decodeRun(v: unknown): RunRecord | null {
  if (!isObj(v) || typeof v.id !== "string" || !RUN_STATUSES.has(str(v.status))) return null;
  return { id: v.id, ordinal: num(v.ordinal), status: v.status as Exclude<ThreadStatus, "idle">, userMessageId: str(v.userMessageId) };
}

function decodeMessage(v: unknown): MessageRecord | null {
  if (!isObj(v) || typeof v.id !== "string") return null;
  const role = v.role === "assistant" || v.role === "user" || v.role === "system" ? v.role : null;
  if (!role) return null;
  return { id: v.id, role, text: str(v.text), streaming: v.streaming === true, createdAt: str(v.createdAt), imported: v.runId === null };
}

function decodeRequest(v: unknown): RequestRecord | null {
  if (!isObj(v) || typeof v.id !== "string") return null;
  return {
    id: v.id,
    kind: str(v.kind),
    pending: v.status === "pending",
    nativeId: isObj(v.nativeRequestRef) ? strOrNull(v.nativeRequestRef.nativeId) : null,
    createdAt: str(v.createdAt),
  };
}

const list = <T>(v: unknown, decode: (x: unknown) => T | null): T[] => arr(v).flatMap((x) => decode(x) ?? []);

const rowItems = (rows: unknown): unknown[] => arr(rows).map((row) => (isObj(row) ? row.item : null));

/** T3's cursor for what comes before, while it says there is more. */
const olderOf = (more: unknown, cursor: unknown): string | null => (more === true ? strOrNull(cursor) : null);

/** Turn items of a snapshot projection: the visible rows plus the records the server kept apart. */
function snapshotTurns(projection: Obj): TurnRecord[] {
  const raw = [...arr(projection.turnItems), ...rowItems(projection.visibleTurnItems)];
  return list(raw, decodeTurnItem);
}

const EVENT_DECODERS: Record<string, (payload: unknown, sequence: number) => ThreadItem | null> = {
  "run.created": (p, sequence) => mapOr(decodeRun(p), (run) => ({ kind: "run", sequence, run })),
  "run.updated": (p, sequence) => mapOr(decodeRun(p), (run) => ({ kind: "run", sequence, run })),
  "message.updated": (p, sequence) => mapOr(decodeMessage(p), (message) => ({ kind: "message", sequence, message })),
  "runtime-request.updated": (p, sequence) => mapOr(decodeRequest(p), (request) => ({ kind: "request", sequence, request })),
  "turn-item.updated": (p, sequence) => {
    const turn = decodeTurnItem(p);
    const said = decodeSaid(p);
    return turn || said ? { kind: "turn", sequence, turn, said } : null;
  },
};

const mapOr = <A>(a: A | null, f: (a: A) => ThreadItem): ThreadItem | null => (a === null ? null : f(a));

/** Returns null for values that are not thread stream items at all. */
export function decodeThreadItem(v: unknown): ThreadItem | null {
  if (!isObj(v)) return null;
  const sequence = num(v.sequence);
  switch (v.kind) {
    case "synchronized":
      return { kind: "synchronized" };
    case "snapshot": {
      const p = isObj(v.projection) ? v.projection : {};
      return {
        kind: "snapshot",
        sequence: num(v.snapshotSequence),
        runs: list(p.runs, decodeRun),
        messages: list(p.messages, decodeMessage),
        requests: list(p.runtimeRequests, decodeRequest),
        turns: snapshotTurns(p),
        said: list(rowItems(p.visibleTurnItems), decodeSaid),
        older: olderOf(v.hasMoreHistory, v.historyCursor),
      };
    }
    case "event": {
      const event = isObj(v.event) ? v.event : {};
      return EVENT_DECODERS[str(event.type)]?.(event.payload, sequence) ?? { kind: "skip", sequence };
    }
    case "text-delta":
      if (v.target !== "message") return { kind: "skip", sequence };
      return { kind: "delta", sequence, messageId: str(v.id), offset: num(v.offset), chunk: str(v.chunk), done: v.done === true };
    case "unknown-event":
      return { kind: "skip", sequence };
    default:
      return null;
  }
}

/** The body of `GET /api/orchestration/threads/:id/bounded` is a snapshot without its `kind`. */
export function decodeBoundedSnapshot(v: unknown): ThreadItem | null {
  return isObj(v) ? decodeThreadItem({ ...v, kind: "snapshot" }) : null;
}

/** The body of `GET /api/orchestration/threads/:id/history`: one older page of the conversation. */
export function decodeHistoryPage(v: unknown): HistoryPage | null {
  if (!isObj(v) || !Array.isArray(v.items)) return null;
  return { said: list(rowItems(v.items), decodeSaid), older: olderOf(v.hasMoreHistory, v.nextCursor) };
}
