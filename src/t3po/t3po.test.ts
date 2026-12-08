import { describe, expect, test } from "bun:test";
import type { T3Client } from "../t3/client.ts";
import type { ThreadShell } from "../t3/types.ts";
import { HUD_SUFFIX } from "./hud.ts";
import { T3PO_INSTRUCTIONS } from "./prompt.ts";
import { T3PO_TITLE, ensureT3po, findT3po, resetT3po, t3poHome, t3poMessage } from "./t3po.ts";

const thread = (id: string, over: Partial<ThreadShell> = {}): ThreadShell => ({
  id,
  projectId: "home",
  title: T3PO_TITLE,
  status: "idle",
  pendingRuntimeRequest: null,
  lastError: null,
  updatedAt: "2026-12-01T00:00:00.000Z",
  settledAt: null,
  settledOverride: null,
  archivedAt: null,
  parentThreadId: null,
  ...over,
});

function fakeClient() {
  const sent: { tag: string; payload: Record<string, unknown> }[] = [];
  let n = 0;
  const client: T3Client = {
    async dispatch(payload) {
      sent.push({ tag: "dispatch", payload });
      return {};
    },
    async launchThread(payload) {
      sent.push({ tag: "launch", payload });
      return { threadId: `new${++n}` };
    },
    async latestReply() {
      return null;
    },
    close() {},
  };
  return { client, sent };
}

describe("findT3po", () => {
  test("picks the newest live thread with the exact title", () => {
    const threads = [
      thread("old", { updatedAt: "2026-12-01T00:00:00.000Z" }),
      thread("new", { updatedAt: "2026-12-02T00:00:00.000Z" }),
      thread("gone", { updatedAt: "2026-12-03T00:00:00.000Z", archivedAt: "2026-12-03T00:00:00.000Z" }),
      thread("child", { updatedAt: "2026-12-04T00:00:00.000Z", parentThreadId: "new" }),
      thread("other", { updatedAt: "2026-12-05T00:00:00.000Z", title: "T-3PO notes" }),
    ];
    expect(findT3po(threads)?.id).toBe("new");
  });

  test("finds a dev checkout's tagged title and nothing when there is none", () => {
    expect(findT3po([thread("a", { title: "demo: T-3PO" })], "demo: T-3PO")?.id).toBe("a");
    expect(findT3po([thread("a", { title: "web: refactor" })])).toBeNull();
  });
});

test("t3poHome is the built-in scratch project", () => {
  expect(t3poHome([{ id: "p1", title: "web" }, { id: "p2", title: "No project" }])).toBe("p2");
  expect(t3poHome([{ id: "p1", title: "web" }])).toBeNull();
});

test("t3poMessage asks for a HUD block", () => {
  expect(t3poMessage("tell billing to skip the migration")).toBe(`tell billing to skip the migration${HUD_SUFFIX}`);
});

describe("ensureT3po", () => {
  test("returns the existing thread without touching T3", async () => {
    const { client, sent } = fakeClient();
    expect(await ensureT3po(client, { threads: [thread("t1")], projectId: "home" })).toBe("t1");
    expect(sent).toEqual([]);
  });

  test("creates a pinned thread whose first message is the standing instructions", async () => {
    const { client, sent } = fakeClient();
    expect(await ensureT3po(client, { threads: [], projectId: "home" })).toBe("new1");
    expect(sent.map((s) => s.tag)).toEqual(["launch", "dispatch"]);
    expect(sent[0]!.payload).toMatchObject({
      projectId: "home",
      title: T3PO_TITLE,
      runtimeMode: "full-access",
      workspaceStrategy: { type: "root" },
      initialMessage: { text: T3PO_INSTRUCTIONS, attachments: [] },
    });
    expect(sent[1]!.payload).toMatchObject({ type: "thread.pin", threadId: "new1" });
  });
});

test("resetT3po starts a fresh thread and archives every older one", async () => {
  const { client, sent } = fakeClient();
  const id = await resetT3po(client, { threads: [thread("a"), thread("b"), thread("x", { title: "web" })], projectId: "home" });
  expect(id).toBe("new1");
  const archived = sent.filter((s) => s.payload.type === "thread.archive").map((s) => s.payload.threadId);
  expect(archived.sort()).toEqual(["a", "b"]);
});
