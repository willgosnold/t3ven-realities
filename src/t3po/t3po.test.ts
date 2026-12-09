import { describe, expect, test } from "bun:test";
import type { ThreadShell } from "../t3/types.ts";
import { T3PO_INSTRUCTIONS } from "./prompt.ts";
import { T3PO_DEFAULT_MODEL, T3PO_NAME, type T3poClient, ensureT3po, findT3po, resetT3po, setT3poModel } from "./t3po.ts";

const thread = (id: string, over: Partial<ThreadShell> = {}): ThreadShell => ({
  id,
  projectId: "home",
  title: T3PO_NAME,
  status: "idle",
  pendingRuntimeRequest: null,
  lastError: null,
  updatedAt: "2026-12-01T00:00:00.000Z",
  settledAt: null,
  settledOverride: null,
  archivedAt: null,
  parentThreadId: null,
  tags: [T3PO_NAME],
  ...over,
});

function fakeClient() {
  const sent: { tag: string; payload: Record<string, unknown> }[] = [];
  let n = 0;
  const client: T3poClient = {
    async dispatch(payload) {
      sent.push({ tag: "dispatch", payload });
      return {};
    },
    async ensureScratch() {
      sent.push({ tag: "ensureScratch", payload: {} });
      return "scratch";
    },
    async launchThread(payload) {
      sent.push({ tag: "launch", payload });
      return { threadId: `new${++n}` };
    },
  };
  return { client, sent };
}

describe("findT3po", () => {
  test("picks the newest live top-level thread with the tag", () => {
    const threads = [
      thread("old", { updatedAt: "2026-12-01T00:00:00.000Z" }),
      thread("new", { updatedAt: "2026-12-02T00:00:00.000Z" }),
      thread("gone", { updatedAt: "2026-12-03T00:00:00.000Z", archivedAt: "2026-12-03T00:00:00.000Z" }),
      thread("child", { updatedAt: "2026-12-04T00:00:00.000Z", parentThreadId: "new" }),
      thread("other", { updatedAt: "2026-12-05T00:00:00.000Z", tags: ["T-3PO notes"] }),
    ];
    expect(findT3po(threads)?.id).toBe("new");
  });

  test("goes by the tag, so a rename keeps it and a thread merely titled T-3PO is not it", () => {
    expect(findT3po([thread("a", { title: "my concierge" })])?.id).toBe("a");
    expect(findT3po([thread("a", { tags: [] })])).toBeNull();
    expect(findT3po([thread("a", { tags: undefined })])).toBeNull();
  });

  test("a dev checkout finds its own demo-tagged T-3PO and nothing else", () => {
    const dev = "demo: T-3PO";
    expect(findT3po([thread("real"), thread("a", { title: dev, tags: [dev] })], dev)?.id).toBe("a");
    expect(findT3po([thread("a", { title: dev, tags: [dev] })])).toBeNull();
  });
});

describe("ensureT3po", () => {
  test("returns the existing thread without touching T3", async () => {
    const { client, sent } = fakeClient();
    expect(await ensureT3po(client, { threads: [thread("t1")] })).toEqual({ threadId: "t1", created: false });
    expect(sent).toEqual([]);
  });

  test("creates it in the scratch project on the recommended model, tagged and pinned, its first message the instructions", async () => {
    const { client, sent } = fakeClient();
    expect(await ensureT3po(client, { threads: [] })).toEqual({ threadId: "new1", created: true });
    expect(sent.map((s) => s.tag)).toEqual(["ensureScratch", "launch", "dispatch", "dispatch"]);
    expect(sent[1]!.payload).toMatchObject({
      projectId: "scratch",
      title: T3PO_NAME,
      modelSelection: T3PO_DEFAULT_MODEL,
      runtimeMode: "full-access",
      workspaceStrategy: { type: "root" },
      initialMessage: { text: T3PO_INSTRUCTIONS, attachments: [] },
    });
    expect(T3PO_DEFAULT_MODEL).toEqual({ instanceId: "claudeAgent", model: "claude-opus-5-5", options: [{ id: "effort", value: "medium" }] });
    expect(sent[2]!.payload).toMatchObject({ type: "thread.tag.set", threadId: "new1", tag: T3PO_NAME, tagged: true });
    expect(sent[3]!.payload).toMatchObject({ type: "thread.pin", threadId: "new1" });
  });

  test("a given project is used as is", async () => {
    const { client, sent } = fakeClient();
    await ensureT3po(client, { threads: [], projectId: "demo" });
    expect(sent.map((s) => s.tag)).toEqual(["launch", "dispatch", "dispatch"]);
    expect(sent[0]!.payload.projectId).toBe("demo");
  });
});

test("resetT3po starts a fresh thread and archives every older one", async () => {
  const { client, sent } = fakeClient();
  const id = await resetT3po(client, { threads: [thread("a"), thread("b"), thread("x", { title: "web", tags: [] })] });
  expect(id).toBe("new1");
  const archived = sent.filter((s) => s.payload.type === "thread.archive").map((s) => s.payload.threadId);
  expect(archived.sort()).toEqual(["a", "b"]);
});

test("resetT3po keeps the model the operator chose for the old T-3PO", async () => {
  const { client, sent } = fakeClient();
  const opus = { instanceId: "claudeAgent", model: "claude-opus-5-5", options: [{ id: "effort", value: "low" }] };
  await resetT3po(client, { threads: [thread("a", { model: opus })] });
  expect(sent.find((s) => s.tag === "launch")?.payload.modelSelection).toEqual(opus);
  await resetT3po(client, { threads: [] });
  expect(sent.filter((s) => s.tag === "launch").at(-1)?.payload.modelSelection).toEqual(T3PO_DEFAULT_MODEL);
});

describe("setT3poModel", () => {
  const sonnetLow = { instanceId: "claudeAgent", model: "claude-sonnet-5-5", options: [{ id: "effort", value: "low" }] };
  const opusMedium = { instanceId: "claudeAgent", model: "claude-opus-5-5", options: [{ id: "effort", value: "medium" }] };
  const terra = { instanceId: "codex", model: "gpt-6.1-terra", options: [{ id: "reasoningEffort", value: "low" }] };

  test("moves the live T-3PO to the model for its next turn, on the same provider", async () => {
    const { client, sent } = fakeClient();
    const id = await setT3poModel(client, { threads: [thread("t", { model: sonnetLow })] }, opusMedium);
    expect(id).toBe("t");
    expect(sent).toEqual([{ tag: "dispatch", payload: expect.objectContaining({ type: "thread.model-selection.set", threadId: "t", modelSelection: opusMedium }) }]);
  });

  test("switches provider the way T3 Code does when the model is another provider's", async () => {
    const { client, sent } = fakeClient();
    await setT3poModel(client, { threads: [thread("t", { model: sonnetLow })] }, terra);
    expect(sent.map((s) => s.payload.type)).toEqual(["provider.switch"]);
  });

  test("sends nothing when T-3PO already runs that model, whatever the option order", async () => {
    const { client, sent } = fakeClient();
    const current = { ...opusMedium, options: [{ id: "fastMode", value: true }, { id: "effort", value: "medium" }] };
    const wanted = { ...opusMedium, options: [{ id: "effort", value: "medium" }, { id: "fastMode", value: true }] };
    expect(await setT3poModel(client, { threads: [thread("t", { model: current })] }, wanted)).toBe("t");
    expect(sent).toEqual([]);
  });

  test("with no T-3PO yet, starts one on the chosen model", async () => {
    const { client, sent } = fakeClient();
    expect(await setT3poModel(client, { threads: [] }, opusMedium)).toBe("new1");
    expect(sent.find((s) => s.tag === "launch")?.payload.modelSelection).toEqual(opusMedium);
  });
});

test("T-3PO's instructions ask no thread, its own replies included, for a HUD or NEXT block", () => {
  expect(T3PO_INSTRUCTIONS).not.toMatch(/HUD|NEXT/);
  expect(T3PO_INSTRUCTIONS).toMatch(/at most four lines, plain ASCII, each under 40 characters/);
  expect(T3PO_INSTRUCTIONS).toMatch(/^[\x00-\x7f]*$/);
});

describe("what T-3PO knows of the machines", () => {
  test("it asks T3 afresh each time, so a link added, removed or asleep since the last turn is what it acts on", () => {
    expect(T3PO_INSTRUCTIONS).toContain("call t3_environment_links afresh");
    expect(T3PO_INSTRUCTIONS).toContain("Never answer from an earlier call");
    expect(T3PO_INSTRUCTIONS).toContain("unreachable: asleep");
  });

  test("no machine is written into its instructions, so nothing there goes stale", () => {
    for (const name of ["bob", "elitebook", "macbook", "laptop"]) expect(T3PO_INSTRUCTIONS.toLowerCase()).not.toContain(name);
  });

  test("every launch reply names the machine, and Undo and queued follow-ups say where", () => {
    expect(T3PO_INSTRUCTIONS).toContain("Started: <title>\nin <project> on <machine>");
    expect(T3PO_INSTRUCTIONS).toContain("Undone: <title> on <machine>");
    expect(T3PO_INSTRUCTIONS).toContain("Queued for <title> on <machine>");
  });
});
