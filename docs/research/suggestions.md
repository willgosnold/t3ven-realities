# Prompt suggestions on the glasses

T3 Code's Labs setting **Suggest next prompt** predicts your next message. References are to
`~/Projects/t3code` at v0.1.15-nightly.20261206.5825, the server on bob.

## How T3 Code does it (fact, from the source)

- `promptSuggestionsEnabled` is a server setting, off by default (`contracts/src/settings.ts:1584`).
- After a completed turn the provider makes one suggestion. Claude gets it from the Agent SDK
  option `promptSuggestions` (`ClaudeAdapterV2.ts:2820`) as a `prompt_suggestion` message after
  `result` (`:12044`). Codex gets it from `thread/sample` at low effort with a fixed prompt, "under
  20 words" (`CodexAdapterV2.ts:360`, `:2810`).
- The server keeps the latest per thread in memory, at most 256 threads (`ProviderSessionManager.ts:128`,
  `:3398`). A restart loses them. Nothing reaches the shell or the thread feed.
- `orchestration.subscribePromptSuggestion {threadId}` streams `{runId, text}` or `null`, once at
  subscribe and on every change (`orchestrationV2.ts:4538`). It needs only the read scope
  (`apps/server/src/auth/RpcAuthorization.ts:69`).
- The web composer shows it as placeholder text while its `runId` is the latest completed run,
  on devices with a mouse only, and Tab accepts it (`apps/web/src/components/chat/usePromptSuggestion.ts:63`).
- Subagents and `delegate_task` children get none (`ClaudeAdapterV2.ts:14921`). Claude reads the
  setting when a query opens, Codex every turn (`ProviderSessionManager.ts:545`).

## How Claude Code writes it (fact, from the Claude Code 2.1.337 binary)

It is one extra call: a one-turn fork of the session that reads the session's prompt cache and
may not use tools. Its prompt opens `[SUGGESTION MODE: Suggest what the user might naturally type
next into Claude Code.]`, asks for 2 to 12 words, gives "commit this", "push it" and "go ahead" as
examples, and orders silence "after error or misunderstanding" and when "the next step isn't
obvious". The CLI skips the call before the second assistant message, after an API error, in plan
mode, and after a turn with more than 10k uncached tokens. Inference: the fork runs on the
thread's model, so Haiku threads get Haiku suggestions.

## Switched on here

The setting was off on bob. Our bearer token cannot change it: `server.updateSettings` answers
`missing required scope: settings:write`. I set `"promptSuggestionsEnabled": true` in
`~/.t3/userdata/settings.json`, which the server watches, and left it on. Nothing else changed.

## What it suggests (measured, Claude Haiku 5.5, 17 turns)

`bun scripts/suggest-collect.ts --chain` launches six demo threads that end in different ways,
sends each suggestion back once, and records the next. Raw samples: `suggestions-samples.json`.

| Ending | Suggestion | Bytes |
|---|---|---|
| Task done, not committed | `commit this` (1 of 2 runs) | 11 |
| Commit done | `push it` | 7 |
| Step 1 of 4 done | `Do step 2`, `Go ahead with step 2`, `Do step 2, the --version flag` | 9 to 29 |
| Step 2 of 4 done | `do step 3`, `do step 3, the --help flag` | 9 to 26 |
| Plan with open questions | `apply it to both copies and reject NaN and inf`, `Go ahead with the plan` | 46, 22 |
| Plan carried out | `commit this` | 11 |
| Description only | `fix the mul.test.js expected value` (1 of 2) | 34 |
| Test failed on purpose, agent asked in prose | none (0 of 2 each) | |

- 11 of 17 turns had one suggestion, never a list. All fit a 63-byte row, the longest at 46 bytes.
  It arrives 1.9 to 3.1 s after the run ends, median 2.2 s over 10 timed samples.
- Judgment: 10 of 11 are what I would have typed. The odd one proposes fixing a file from another
  demo thread in the same folder. Failures and open questions get nothing, by the prompt's design,
  so those cards still need the canned replies and voice.

## What the glasses do with it

- `src/t3`: `client.subscribeSuggestion(threadId, fn)` decodes each value into `Suggestion {runId,
  text}`. `suggestionFor(thread, suggestion)` applies the web composer's rule, using the shell's
  `latestRunId`, which the decoder now keeps.
- The card's menu leads with `Send "commit this"`: tap the card, tap the row, and the message
  goes as said. Now subscribes for the card on screen, so the row is there on open.
- Quick reply lists the suggestion first, quoted, above the five canned replies, and the canned
  replies alone when there is none. `scripts/fake-t3.ts suggestion` plays both cases.
- For a while the glasses asked the agent for up to three `NEXT:` replies, and on Claude threads
  T3 Code's suggestion then copied one of them (41 of 41). That suffix is gone, and T3 Code's
  suggestion is again the only suggested reply: first on the card's menu and in Quick reply,
  then the facts' rows, then phrases and defaults. The setting must be on; the phone page says
  when it is off, which any read-scope client can tell from `server.getSettings`.
  `docs/DIGEST.md` measures it per model and set with no suffix: present on 59 to 92% of turns,
  sendable 68 to 83%, silent on every long turn and after most failures.
