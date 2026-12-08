// What the operator reads into the recorder (labs/ear-record.html), and the session the ear would
// have heard about while they said it. scripts/ear-names.ts has Piper voices say the same lines,
// so the names corpus and the operator's own recordings score against one list.
import type { VocabularySource } from "../../voice/vocabulary.ts";

/** `text` is shown and scored. `say` is how a synthetic voice is told to pronounce it. */
export interface Sentence {
  id: string;
  text: string;
  say?: string;
}

export const SENTENCES: readonly Sentence[] = [
  { id: "t3po-worktree", text: "Tell T-3PO to start a worktree in t3ven-realities.", say: "tell tee three pee oh to start a worktree in tee three ven realities" },
  { id: "t3po-parakeet", text: "Ask T-3PO what the Parakeet bakeoff thread is doing.", say: "ask tee three pee oh what the parakeet bakeoff thread is doing" },
  { id: "open-earclient", text: "Open earClient.ts and check how it reconnects.", say: "open ear client dot ts and check how it reconnects" },
  { id: "vite-config", text: "Add the ear origin to vite.config.ts.", say: "add the ear origin to vite dot config dot ts" },
  { id: "rebase-main", text: "Rebase feat/ear2 onto origin/main and fix the conflicts.", say: "rebase feat slash ear two onto origin slash main and fix the conflicts" },
  { id: "cherry-pick", text: "Cherry-pick the last commit from fix/oauth-redirect.", say: "cherry pick the last commit from fix slash oauth redirect" },
  { id: "max-hints", text: "Raise MAX_HINTS to 300 in protocol.ts.", say: "raise max hints to three hundred in protocol dot ts" },
  { id: "correct-with-hints", text: "Rename correctWithHints to snapToHints.", say: "rename correct with hints to snap to hints" },
  { id: "pstack-evals", text: "Open the pstack project and run the evals.", say: "open the pea stack project and run the evals" },
  { id: "sherpa-onnx", text: "Steer the sherpa-onnx upgrade thread to drop the Whisper fallback.", say: "steer the sherpa onnx upgrade thread to drop the whisper fallback" },
  { id: "ear-lab", text: "Send this to the Ear Lab thread and use Moonshine for partials.", say: "send this to the ear lab thread and use moonshine for partials" },
  { id: "evenhub-sim", text: "Start a thread in evenhub-sim and fix the long press release.", say: "start a thread in even hub sim and fix the long press release" },
  { id: "kroko", text: "Tell the Kroko streaming thread to stop.", say: "tell the kroko streaming thread to stop" },
  { id: "vitest", text: "Approve the Vitest migration in the Qwen eval worktree.", say: "approve the vitest migration in the qwen eval worktree" },
  { id: "jarvis", text: "Tell Jarvis to pause the deploy until I'm back at my desk.", say: "tell jarvis to pause the deploy until I'm back at my desk" },
  { id: "pr-number", text: "Open pull request 482 and ask for a review.", say: "open pull request four eighty two and ask for a review" },
  { id: "port", text: "Run the ear on port 8766 instead.", say: "run the ear on port eighty seven sixty six instead" },
  { id: "seconds", text: "Cut the silence to 1.5 seconds and measure again.", say: "cut the silence to one point five seconds and measure again" },
  { id: "bun-test", text: "Run bun test in src/voice and commit if it passes.", say: "run bun test in source slash voice and commit if it passes" },
  { id: "git-stash", text: "Don't use git stash, make a work in progress commit.", say: "don't use git stash, make a work in progress commit" },
  { id: "grep", text: "Grep for silenceMs across the ear folder.", say: "grep for silence m s across the ear folder" },
  { id: "package-json", text: "Pin sherpa-onnx-node in package.json.", say: "pin sherpa onnx node in package dot json" },
  { id: "hints-test", text: "Add a case to hints.test.ts for the Silero hint.", say: "add a case to hints dot test dot ts for the silero hint" },
  { id: "steer-helper", text: "No, use the existing helper in the billing module instead.", say: "no, use the existing helper in the billing module instead" },
  { id: "steer-test", text: "Also add a test for the zero tax case.", say: "also add a test for the zero tax case" },
  { id: "approve", text: "Yes, go ahead and delete the old migration file.", say: "yes, go ahead and delete the old migration file" },
  { id: "stop", text: "Stop, that's the wrong branch.", say: "stop, that's the wrong branch" },
  { id: "doing", text: "What is the agent doing right now?", say: "what is the agent doing right now" },
  { id: "typescript", text: "Check the TypeScript errors in the server package and fix them.", say: "check the typescript errors in the server package and fix them" },
  { id: "websocket", text: "Refactor the WebSocket client so it reconnects with exponential backoff.", say: "refactor the websocket client so it reconnects with exponential backoff" },
  { id: "dotfiles", text: "Update my dotfiles so tmux starts in the t3code folder.", say: "update my dotfiles so tee mux starts in the tee three code folder" },
  { id: "earmd", text: "Put the new table in docs/EAR.md under engine choice.", say: "put the new table in docs slash ear dot m d under engine choice" },
  { id: "transcriber", text: "The Transcriber interface stays the same, only the ear changes.", say: "the transcriber interface stays the same, only the ear changes" },
  { id: "open-ts", text: "Look at open.ts where the hints are built.", say: "look at open dot ts where the hints are built" },
  { id: "haiku", text: "Try Haiku for the correction pass and keep the process warm.", say: "try haiku for the correction pass and keep the process warm" },
  { id: "tailscale", text: "Mount the ear under tailscale serve at slash ear.", say: "mount the ear under tailscale serve at slash ear" },
  { id: "deadline", text: "Ship it by Friday at 3 pm if CI is green.", say: "ship it by friday at three p m if C I is green" },
  { id: "refactor-billing", text: "Tell Refactor billing to skip the migration for now.", say: "tell refactor billing to skip the migration for now" },
  { id: "silero", text: "Silero hears the end of speech, Parakeet writes the final.", say: "silero hears the end of speech, parakeet writes the final" },
  { id: "settle", text: "Settle the OAuth thread, it's done.", say: "settle the oauth thread, it's done" },
];

/**
 * The session around those sentences: what the app holds while the operator talks. Projects and
 * thread titles are all the hints the app sent before the vocabulary grew; the rest is the
 * branches, files, commands and the operator's own lines it now adds.
 */
export const SESSION: VocabularySource = {
  names: ["T-3PO", "t3ven-realities", "t3code", "pstack", "dotfiles", "evenhub-sim", "Ear Lab", "Fix OAuth redirect", "Refactor billing", "Parakeet bakeoff", "Kroko streaming", "Qwen eval", "Vitest migration", "sherpa-onnx upgrade"],
  branches: ["feat/ear2", "fix/oauth-redirect", "lab/canvas", "feat/pocket", "main", "feat/t3po2", "feat/android", "feat/look", "feat/phrases", "feat/rest", "feat/facts", "fix/polish", "fix/gauntlet", "feat/go-live"],
  activity: [
    "Run: bun test src/voice/earClient.test.ts",
    "Edit src/voice/earClient.ts",
    "Edit vite.config.ts",
    "Run: git rebase origin/main",
    "Search: MAX_HINTS",
    "Edit src/voice/protocol.ts",
    "Edit ear/hints.ts",
    "Edit ear/hints.test.ts",
    "Run: rg correctWithHints ear src",
    "Edit src/hud/open.ts",
    "Edit package.json",
    "Edit docs/EAR.md",
    "Run: bun scripts/ear-bench.ts --engine parakeet",
    "Read ear/engine.ts",
    "The Transcriber interface lives in src/voice/transcriber.ts and the engine reads silenceMs from EngineOptions.",
    "You: use Moonshine for partials and keep Silero for the end of speech",
    "You: tell Jarvis the deploy waits",
    "You: try Haiku for the correction pass",
    // Everything else the threads touched: names the operator did not say, which must not snap.
    ...["actions.ts", "approve.ts", "app.ts", "base.ts", "boot.ts", "bridge-log.ts", "bridge.ts", "card.ts", "check-build.ts", "client.ts", "commands.ts", "decode.ts", "drivers.ts", "events.ts", "fake-t3.ts", "feed.ts", "filter.ts", "fixtures.ts", "font.ts", "frame.ts", "home.ts", "hud.ts", "live.ts", "loop.ts", "models.ts", "notice.ts", "notify-watch.ts", "pack-trace.ts", "page.ts", "pairing.ts", "problems.ts", "prompt.ts", "question.ts", "quick.ts", "render.ts", "scenes.ts", "secret.ts", "serve.ts", "shell.ts", "snooze.ts", "start.ts", "state.ts", "suggestion.ts", "t3po.ts", "tag.ts", "thread-decode.ts", "working.ts", "wav.ts"].map((f) => `Edit src/${f}`),
    "Run: bun run typecheck", "Run: bunx tsc --noEmit", "Search: rebuildPageContainer", "Search: textContainerUpgrade", "Read src/hud/screens/voice.ts",
    "Run: bun scripts/sim.ts up --fake question", "Search: createStartUpPageContainer", "Search: onEvenHubEvent", "Read src/app/drivers.ts",
  ],
};
