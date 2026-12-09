import { describe, expect, test } from "bun:test";
import { moveLine, moveNotice, moveThread, reasonOf } from "./move.ts";

/** A thread's machine as T3 answers the two calls a move makes. */
function machine(options: unknown[], start: () => unknown) {
  const calls: [string, unknown][] = [];
  return {
    calls,
    client: {
      async request(tag: string, payload: unknown) {
        calls.push([tag, payload]);
        if (tag === "threadHandoff.options") return { options };
        return start();
      },
    },
  };
}
const laptop = { environmentId: "env-laptop", label: "laptop", projectId: "proj-api", reason: null };

describe("moveThread", () => {
  test("moves to the linked machine named by id, into the project T3 matched there", async () => {
    const m = machine([laptop], () => ({ state: "departed", handoffId: "h", environmentId: "env-laptop", label: "laptop", threadId: "there-1" }));
    expect(await moveThread(m.client, "t1", { environmentId: "env-laptop", label: "laptop" })).toEqual({ kind: "moved", to: "laptop", threadId: "there-1" });
    expect(m.calls[1]).toEqual(["threadHandoff.start", { threadId: "t1", environmentId: "env-laptop", projectId: "proj-api" }]);
  });

  test("finds the home machine by its label, which is all a linked machine's client knows of it", async () => {
    const bob = { environmentId: "env-bob", label: "bob", projectId: "proj-api", reason: null };
    const m = machine([bob], () => ({ state: "departing", handoffId: "h", environmentId: "env-bob", label: "bob" }));
    expect(await moveThread(m.client, "t1", { label: "Bob" })).toEqual({ kind: "moving", to: "bob" });
  });

  test("a machine with no project of the thread's repository: T3's reason, and nothing starts", async () => {
    const m = machine([{ ...laptop, projectId: null, reason: "No project there has this repository (github.com/x/y). Add it there first." }], () => {
      throw new Error("must not start");
    });
    expect(await moveThread(m.client, "t1", { environmentId: "env-laptop", label: "laptop" })).toEqual({ kind: "refused", to: "laptop", why: "No project there has this repository (github.com/x/y). Add it there first." });
    expect(m.calls.map((c) => c[0])).toEqual(["threadHandoff.options"]);
  });

  test("a machine the thread's machine does not link to", async () => {
    const m = machine([], () => null);
    expect(await moveThread(m.client, "t1", { label: "bob" })).toEqual({ kind: "refused", to: "bob", why: "This thread's machine has no link to bob." });
  });

  test("a thread running a turn: T3 refuses, and its words come back", async () => {
    const m = machine([laptop], () => {
      throw new Error('T3 request failed: [{"_tag":"Fail","error":{"_tag":"ThreadHandoffError","reason":"refused","message":"The thread is running a turn. Stop it, then move it."}}]');
    });
    const out = await moveThread(m.client, "t1", { environmentId: "env-laptop", label: "laptop" });
    expect(out).toEqual({ kind: "refused", to: "laptop", why: "The thread is running a turn. Stop it, then move it." });
    expect(moveLine(out)).toBe("Not moved: The thread is running a turn. Stop it, then move it.");
  });

  test("a move that failed there says what failed", async () => {
    const m = machine([laptop], () => ({ state: "failed", handoffId: "h", environmentId: "env-laptop", label: "laptop", lastError: "The linked environment refused the upload (HTTP 413)." }));
    expect(moveLine(await moveThread(m.client, "t1", { environmentId: "env-laptop", label: "laptop" }))).toBe("Not moved: The linked environment refused the upload (HTTP 413).");
  });
});

test("reasonOf keeps a plain error's message", () => {
  expect(reasonOf(new Error("T3 is offline"))).toBe("T3 is offline");
});

test("moveNotice says the outcome in a strip's few words", () => {
  const refused = (why: string) => moveNotice({ kind: "refused", to: "bob", why });
  expect(moveNotice({ kind: "moved", to: "bob", threadId: "x" })).toBe("Moved to bob");
  expect(refused("The thread is running a turn. Stop it, then move it.")).toBe("Stop it first");
  expect(refused("No project there has this repository (k). Add it there first.")).toBe("No project on bob");
  expect(refused("This thread's machine has no link to bob.")).toBe("bob not linked");
  expect(refused("Not answering right now.")).toBe("bob asleep");
  expect(refused("Something else.")).toBe("Not moved");
});
