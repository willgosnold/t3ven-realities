import { expect, test } from "bun:test";
import { asWords } from "./hints.ts";
import { acceptRevision, revisionPrompt } from "./revise.ts";

const vocab = asWords(["T-3PO", "earClient.ts"]);

test("a revision that fixes the words is kept, with the hints' spelling restored", () => {
  expect(acceptRevision("tell tea three po to open ear client dot ts", "Tell T3PO to open earClient.ts.", vocab)).toBe("Tell T-3PO to open earClient.ts.");
});

test("a revision that talks, spans lines or adds words is refused", () => {
  const raw = "Open earClient.ts and check how it reconnects.";
  expect(acceptRevision(raw, "Open earClient.ts and check how it reconnects.\n\nWait, I need to be precise here.", vocab)).toBeNull();
  expect(acceptRevision("Update my.file so tmux starts", "Update my package.json, vite.config.ts, and start.ts files", vocab)).toBeNull();
  expect(acceptRevision(raw, "   ", vocab)).toBeNull();
});
