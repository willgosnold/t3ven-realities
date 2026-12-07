import { describe, expect, test } from "bun:test";
import {
  applyShellItems,
  emptyShell,
  initialHud,
  onInput,
  render,
  replyNeeded,
  threadRows,
  withReply,
  type Hud,
  type Shell,
} from "./model.ts";
import type { ShellItem, ThreadShell } from "../t3/types.ts";
import { decodeLatestReply } from "../t3/decode.ts";

let clock = 0;
const thread = (id: string, over: Partial<ThreadShell> = {}): ThreadShell => ({
  id,
  projectId: "p1",
  title: id,
  status: "idle",
  pendingRuntimeRequest: null,
  lastError: null,
  updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, clock++)).toISOString(),
  settledAt: null,
  settledOverride: null,
  archivedAt: null,
  parentThreadId: null,
  ...over,
});

const snapshot = (seq: number, threads: ThreadShell[], enrichment = false): ShellItem => ({
  kind: "snapshot",
  snapshotSequence: seq,
  threads,
  archivedThreads: [],
  projects: [{ id: "p1", title: "proj" }],
  enrichment,
});

const shellOf = (...threads: ThreadShell[]): Shell => applyShellItems(emptyShell(), [snapshot(10, threads)]);
const hudOf = (shell: Shell, over: Partial<Hud> = {}): Hud => ({ ...initialHud(), shell, connection: "live", ...over });
const approval = (id = "req1") => ({ id, kind: "command" as const, blocking: true });
const ids = (s: Shell) => threadRows(s).map((r) => r.threadId);

describe("applyShellItems", () => {
  test("authoritative snapshot replaces threads and projects", () => {
    const a = shellOf(thread("a"), thread("b"));
    const b = applyShellItems(a, [snapshot(20, [thread("c")])]);
    expect([...b.threads.keys()]).toEqual(["c"]);
    expect(b.sequence).toBe(20);
  });

  test("enrichment snapshot replaces only projects", () => {
    const a = shellOf(thread("a"));
    const enrich: ShellItem = { ...snapshot(10, [], true), projects: [{ id: "p2", title: "other" }] } as ShellItem;
    const b = applyShellItems(a, [enrich]);
    expect([...b.threads.keys()]).toEqual(["a"]);
    expect([...b.projects.keys()]).toEqual(["p2"]);
  });

  test("events at or below the snapshot sequence are ignored", () => {
    const a = shellOf(thread("a", { title: "old" }));
    const stale: ShellItem = { kind: "thread.updated", sequence: 10, location: "active", thread: thread("a", { title: "stale" }) };
    const fresh: ShellItem = { kind: "thread.updated", sequence: 11, location: "active", thread: thread("a", { title: "new" }) };
    expect(applyShellItems(a, [stale]).threads.get("a")?.title).toBe("old");
    expect(applyShellItems(a, [fresh]).threads.get("a")?.title).toBe("new");
  });

  test("archive location and thread.removed drop the thread", () => {
    const a = shellOf(thread("a"), thread("b"));
    const archived: ShellItem = { kind: "thread.updated", sequence: 11, location: "archive", thread: thread("a") };
    const removed: ShellItem = { kind: "thread.removed", sequence: 12, location: "active", threadId: "b" };
    expect([...applyShellItems(a, [archived, removed]).threads.keys()]).toEqual([]);
  });
});

describe("threadRows", () => {
  test("sorts by attention, then updatedAt desc", () => {
    const shell = shellOf(
      thread("idle-old"),
      thread("failed", { status: "failed" }),
      thread("running", { status: "running" }),
      thread("question", { pendingRuntimeRequest: { id: "q", kind: "user_input", blocking: true } }),
      thread("approve", { status: "waiting", pendingRuntimeRequest: approval() }),
      thread("idle-new"),
    );
    expect(ids(shell)).toEqual(["approve", "question", "running", "failed", "idle-new", "idle-old"]);
    expect(threadRows(shell).map((r) => r.label[0])).toEqual(["!", "?", ">", "x", " ", " "]);
  });

  test("hides settled, archived, and child threads", () => {
    const shell = shellOf(
      thread("ok"),
      thread("settled", { settledOverride: "settled" }),
      thread("child", { parentThreadId: "ok" }),
      thread("archived", { archivedAt: "2026-01-01T00:00:00Z" }),
    );
    expect(ids(shell)).toEqual(["ok"]);
  });

  test("takes at most 19 rows", () => {
    const shell = shellOf(...Array.from({ length: 30 }, (_, i) => thread(`t${i}`)));
    expect(threadRows(shell)).toHaveLength(19);
  });

  test("labels are at most 63 bytes, ASCII only", () => {
    const shell = shellOf(thread("a", { title: "café — " + "x".repeat(200) }));
    const label = threadRows(shell)[0]!.label;
    expect(new TextEncoder().encode(label).length).toBeLessThanOrEqual(63);
    expect(label).toMatch(/^[\x20-\x7e]+$/);
    expect(label.startsWith("  cafe - xxx")).toBe(true);
  });
});

describe("render", () => {
  test("list screen shows a header when not live and a placeholder when empty", () => {
    const empty = render(hudOf(emptyShell(), { connection: "offline" }));
    expect(empty).toEqual({ kind: "list", name: "threads", items: ["-- offline, retrying --", "(no active threads)"], targets: [null, null] });
  });

  test("thread screen strips markdown and fits 1000 chars with a footer", () => {
    const text = "# Title\n```ts\nconst a = `b`;\n```\nSee [the docs](http://x.y) and **bold** *it*.\n" + "z".repeat(3000);
    const t = thread("a");
    const hud = withReply(hudOf(shellOf(t), { screen: { kind: "thread", threadId: "a" } }), "a", {
      at: t.updatedAt,
      reply: { role: "assistant", text },
    });
    const page = render(hud);
    if (page.kind !== "text") throw new Error("expected text page");
    expect(page.content.length).toBeLessThanOrEqual(1000);
    expect(page.content).toContain("Title\nconst a = b;\nSee the docs and bold it.");
    expect(page.content).not.toMatch(/[`*#]|\]\(/);
    expect(page.content.endsWith("[2x: back]")).toBe(true);
  });

  test("thread footer offers approval only when one is pending", () => {
    const t = thread("a", { pendingRuntimeRequest: approval() });
    const page = render(hudOf(shellOf(t), { screen: { kind: "thread", threadId: "a" } }));
    expect(page.kind === "text" && page.content.endsWith("[tap: approve] [2x: back]")).toBe(true);
  });

  test("approve screen lists exactly three options", () => {
    const t = thread("a", { pendingRuntimeRequest: approval() });
    const page = render(hudOf(shellOf(t), { screen: { kind: "approve", threadId: "a", requestId: "req1" } }));
    expect(page.kind === "list" && page.items).toEqual(["Allow", "Allow for session", "Deny"]);
  });
});

describe("onInput", () => {
  test("click on a thread row opens the thread screen", () => {
    const hud = hudOf(shellOf(thread("a"), thread("b")));
    const first = ids(hud.shell)[1]!;
    const out = onInput(hud, { type: "click", index: 1 });
    expect(out.hud.screen).toEqual({ kind: "thread", threadId: first });
    expect(out.effects).toEqual([]);
  });

  test("click offsets past the connection header and ignores it", () => {
    const hud = hudOf(shellOf(thread("a")), { connection: "offline" });
    expect(onInput(hud, { type: "click", index: 0 }).hud.screen).toEqual({ kind: "list" });
    expect(onInput(hud, { type: "click", index: 1 }).hud.screen).toEqual({ kind: "thread", threadId: "a" });
  });

  test("tap on a thread with a pending approval opens the approve screen", () => {
    const hud = hudOf(shellOf(thread("a", { pendingRuntimeRequest: approval("r9") })), {
      screen: { kind: "thread", threadId: "a" },
    });
    expect(onInput(hud, { type: "click", index: 0 }).hud.screen).toEqual({ kind: "approve", threadId: "a", requestId: "r9" });
  });

  test("Deny, Allow, and Allow for session map to the right decisions", () => {
    const hud = hudOf(shellOf(thread("a", { pendingRuntimeRequest: approval() })), {
      screen: { kind: "approve", threadId: "a", requestId: "req1" },
    });
    const decisions = [0, 1, 2].map((i) => {
      const out = onInput(hud, { type: "click", index: i });
      expect(out.hud.screen).toEqual({ kind: "thread", threadId: "a" });
      return out.effects;
    });
    expect(decisions).toEqual([
      [{ type: "respond", threadId: "a", requestId: "req1", decision: "accept" }],
      [{ type: "respond", threadId: "a", requestId: "req1", decision: "acceptForSession" }],
      [{ type: "respond", threadId: "a", requestId: "req1", decision: "decline" }],
    ]);
  });

  test("double on the list exits; double elsewhere goes back", () => {
    const list = hudOf(shellOf(thread("a")));
    expect(onInput(list, { type: "double" }).effects).toEqual([{ type: "exit" }]);
    const th = hudOf(shellOf(thread("a")), { screen: { kind: "thread", threadId: "a" } });
    expect(onInput(th, { type: "double" }).hud.screen).toEqual({ kind: "list" });
  });

  test("approval vanishing on the approve screen falls back to the thread screen, with no effect", () => {
    const withReq = shellOf(thread("a", { pendingRuntimeRequest: approval() }));
    const hud = hudOf(withReq, { screen: { kind: "approve", threadId: "a", requestId: "req1" } });
    const resolved = applyShellItems(withReq, [
      { kind: "thread.updated", sequence: 11, location: "active", thread: thread("a") },
    ]);
    const stale = { ...hud, shell: resolved };
    expect(render(stale).kind).toBe("text");
    const out = onInput(stale, { type: "click", index: 2 });
    expect(out.hud.screen).toEqual({ kind: "thread", threadId: "a" });
    expect(out.effects).toEqual([]);
  });

  test("a different approval replacing the one on screen is not answered", () => {
    const hud = hudOf(shellOf(thread("a", { pendingRuntimeRequest: approval("new") })), {
      screen: { kind: "approve", threadId: "a", requestId: "old" },
    });
    expect(onInput(hud, { type: "click", index: 0 }).effects).toEqual([]);
  });

  test("a list click opens the thread that was on screen, even if rows reordered since", () => {
    const before = shellOf(thread("a", { updatedAt: "2026-01-02" }), thread("b", { updatedAt: "2026-01-01" }));
    const hud = hudOf(before);
    const shown = render(hud);
    const reordered = applyShellItems(before, [
      { kind: "thread.updated", sequence: 11, location: "active", thread: thread("b", { updatedAt: "2026-01-03" }) },
    ]);
    const tapped = shown.kind === "list" ? shown.targets.indexOf("a") : -1;
    expect(onInput({ ...hud, shell: reordered }, { type: "click", index: tapped }, shown).hud.screen).toEqual({
      kind: "thread",
      threadId: "a",
    });
  });

  test("vanished thread falls back to the list", () => {
    const hud = hudOf(emptyShell(), { screen: { kind: "thread", threadId: "gone" } });
    expect(onInput(hud, { type: "click", index: 0 }).hud.screen).toEqual({ kind: "list" });
    expect(render(hud).kind).toBe("list");
  });
});

describe("replies", () => {
  test("a thread screen needs its reply until one is stored at the thread's updatedAt", () => {
    const t = thread("a");
    const hud = hudOf(shellOf(t), { screen: { kind: "thread", threadId: "a" } });
    expect(replyNeeded(hudOf(shellOf(t)))).toBeNull();
    expect(replyNeeded(hud)).toEqual({ threadId: "a", at: t.updatedAt });
    const page = render(hud);
    expect(page.kind === "text" ? page.content : "").toContain("(loading...)");

    const fetched = withReply(hud, "a", { at: t.updatedAt, reply: { role: "assistant", text: "done" } });
    expect(replyNeeded(fetched)).toBeNull();

    const moved = applyShellItems(fetched.shell, [
      { kind: "thread.updated", sequence: 11, location: "active", thread: thread("a", { updatedAt: "2027-01-01T00:00:00Z" }) },
    ]);
    expect(replyNeeded({ ...fetched, shell: moved })).toEqual({ threadId: "a", at: "2027-01-01T00:00:00Z" });
  });

  test("the transcript decoder picks the newest assistant or user message", () => {
    const entry = (type: string, text = "") => ({ position: 0, item: { type, text } });
    const transcript = { items: [entry("user_message", "q"), entry("assistant_message", "answer"), entry("command_execution"), entry("reasoning", "hmm")] };
    expect(decodeLatestReply(transcript)).toEqual({ role: "assistant", text: "answer" });
    expect(decodeLatestReply({ items: [entry("user_message", "only me")] })).toEqual({ role: "user", text: "only me" });
    expect(decodeLatestReply({ items: [] })).toBeNull();
  });
});
