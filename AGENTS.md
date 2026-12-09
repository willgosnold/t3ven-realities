# t3ven-realities: agent guide

An Even Realities G2 glasses app that drives a running T3 Code server. Read `docs/VISION.md`
first. Its interaction grammar and taste rules bind every feature. `docs/map/` holds the whole
project as Archify maps: a change to the architecture changes the source of the map it touches
(`docs/map/README.md`). The built pages stay out of git and are served on the tailnet.

## No hardware yet

The operator does not have the glasses. Nothing here has run on a G2. The Pixel phone, the
laptop and bob are real and in use, so the operator uses the app on those first.

- Every guess about the hardware is a row in `docs/ASSUMPTIONS.md`: the default we build on, what
  breaks if it is wrong, and the fallback that already works. Add your row in the PR that needs it.
- Build for the pessimistic answer. A feature that needs the optimistic one ships beside a path
  that does not, and a wrong guess must cost a setting, never a redesign.
- Device facts (screen size, byte caps, gestures, timings) live in one place and are read from
  there. Do not bury one in a screen.
- Try things. A lab that fails is a fine result when the PR says what was learned.

## Setup and checks

    bun install --ignore-scripts
    scripts/dev-env.sh            # .env.local: T3 origin, token, demo project (a worktree copies the main checkout's)
    bun run typecheck && bun test && bun run build     # CI runs these three
    bun scripts/check-build.ts    # and this: no dev token, origin or title filter in a build
    bun scripts/pack.ts           # the .ehpk the operator installs; docs/GO-LIVE.md is the rest

## Verify on the real surface

"It compiles" and "tests pass" are not proof. Drive the app as the operator does and look at the
glasses. The project's verification skill, `.agents/skills/verify-t3ven/SKILL.md`
(`/verify-t3ven` in Claude Code), says how: launch, doctor, one scripted journey per feature in
its feature map, evidence for the PR, cleanup. When you change what a feature does, change its
file in the map and its journey in the same PR.

    bun scripts/verify.ts run <journey>    # one feature end to end on the fake T3, with shots
    bun scripts/verify.ts down             # stops what it started; sim.ts down if you drove by hand

Never hold (`long_press`) in the simulator without the mic feeder running: it hangs the simulator
for good.

## Fences

- **The T3 server is the operator's real workspace.** Reading is fine. Only act on threads you
  launched yourself, whose titles start with this checkout's demo tag (`scripts/lib/tag.ts`).
  Never approve, answer, message, interrupt, settle or archive any other thread.
- The dev HUD shows only demo-tag threads, so simulated taps cannot reach real threads.
  `sim.ts up --all` lifts that for read-only screenshots. Never send input in `--all` mode.
- Launch demo threads in the demo project (`T3VEN_DEMO_PROJECT` in `.env.local`, a throwaway
  folder that `dev-env.sh` registers) on `claudeAgent/claude-haiku-5-5`, as
  `bun scripts/demo.ts launch <name>` does. Bun loads `.env.local` by itself. Keep them few, and
  run `bun scripts/demo.ts cleanup` when you finish.
- `~/Projects/t3code` is the T3 Code source. Read it for contracts. Never edit it. On bob it is
  checked out at the tag of the server that runs there.
- Work runs on bob, a headless server with 20 cores and 62 GB of RAM, shared with the operator's
  own work. It has plenty of disk (about 250 GB free on 2026-12-08). Run `df -h /` before a
  download over 5 GB, and delete what you do not keep.
- Tokens live in `.env.local` only. Never in git, logs, PR text or screenshots.
- **The tailnet is the trust boundary** (the operator's standing rule, 2026-12-08). The operator is
  the only person on it. Reaching a service over the tailnet is proof enough of who is asking, so
  do not make the operator pair, paste or scan a secret for something only the tailnet can reach,
  and do not spend effort hiding a secret from the tailnet. This repo is public and GitHub is not
  the tailnet, so the line above still holds for git, PR text, screenshots and anything else that
  leaves the tailnet. Never put one of these services on Tailscale Funnel or a public address.
- **Every machine gets everything** (the operator's standing rule, 2026-12-09). The operator runs
  T3 on several machines and moves threads between them. Where a thread runs never changes what
  they get for it: summaries, notifications, actions and voice work for a thread on any linked
  machine as they do for one on bob. The one difference is that T-3PO lives on bob. Every card
  names its machine, always, with one machine or with five. A feature that works only for bob's
  threads is not finished.
- Install npm packages with `--ignore-scripts`. Add a dependency only when it earns its place.
- Never `pkill -f` a pattern your own command line contains. Use `sim.ts down`.
- Stay inside the files your brief names. If you must touch another area, keep it to a few
  lines and say so in the PR.

## Code rules

- Pure core, effects at the edge. `src/hud/` has no SDK or network imports. `src/t3/` is the
  only code that talks to T3. `src/surface/even/` is the only code that imports the SDK, behind
  the `Surface` port that `startApp` takes. Device numbers live in `src/surface/profile.ts`.
- Decode external data at the boundary into hand-written types. Trust the types inside.
- Test behaviour through public functions with `bun test`. No tests of private helpers.
- HUD text is ASCII. The hardware font is unverified for anything else.
- A model the shipped app calls is a row in the phone page's Models section with a default,
  never a constant alone. The choice lives on the service that makes the call.
- Experiments go in `src/labs/<name>/` with a `labs/<name>.html` page, off by default. Every
  html page under `labs/` and `dev/` is built automatically; do not edit `vite.config.ts`.

## Delivery

Branch `feat/<slug>` (or `lab/<slug>`), small commits titled `type(scope): subject`, push, and
open a PR that is ready for review. PR body, 40 lines at most, with these headings in order,
empty ones dropped: `Why`, `What changed`, `Scope`, `Tradeoffs`, `Blast Radius`, `Verification`.
Do not merge. The orchestrator reviews and merges.

Screenshots go **in the PR body as images**, not only as links, whenever the change can be seen:
a screen, the phone page, the contact sheet, a chart. Commit them under `docs/shots/<feature>/`,
push, then embed each with the commit pinned so it never goes stale:
`![what it shows](https://raw.githubusercontent.com/willgosnold/t3ven-realities/<head-sha>/docs/shots/<feature>/<file>.png)`.
`bun scripts/verify.ts md docs/shots/<feature>` prints those lines once the shots are pushed.
Put the one or two that prove the feature right under `Why`, and the rest in `Verification`. A
before and after pair beats a single shot. Images do not count toward the 40 lines. Open the PR
on GitHub afterwards and check that they render. Never screenshot a token or the operator's real
thread text.

## Even Hub facts (SDK 0.0.16, simulator 0.9.5)

Verified against the typings and the simulator unless marked otherwise.

- Screen 576x288, 16 green levels. Boot: `waitForEvenAppBridge()`, then
  `createStartUpPageContainer` exactly once (a non-zero result after a reload means it already
  exists: rebuild instead), then `rebuildPageContainer` for structure changes (it flickers) and
  `textContainerUpgrade` for text in place. Use the SDK constructors, not object literals.
- A page holds up to 12 containers: at most 8 list or text, at most 4 image (20-288 wide,
  20-144 tall). Exactly one container has `isEventCapture: 1`. `containerName` is 16 chars max.
- List: 20 items, 63 bytes each, no in-place update, firmware moves the selection. Text: 999
  bytes on create or rebuild, 2000 on upgrade, about 27px per line. At 1000 bytes the simulator
  rejects the page and the bridge promise never settles, so cap text and never await a bridge
  call without a timeout.
- Cost on real glasses (measured by the g2-engine project, not by us): a text update in place
  takes about 59 ms. An image tile takes 150 ms at best and seconds when it holds text. So
  text containers are the fast path, and images are for small regions that change rarely.
  Image containers cannot capture events. See `docs/labs/canvas.md`.
- Events arrive through `bridge.onEvenHubEvent`. A list tap is `listEvent` with
  `currentSelectItemIndex`. Double tap, long press (9) and release (10), and taps on a text page
  are `sysEvent`. Text scroll boundaries are `textEvent`. A missing `eventType` means tap and a
  missing index means 0. `sysEvent.eventSource` tells right temple (1), ring (2), left temple (3).
- Mic: `audioControl(true)` after the startup page exists. Frames arrive as
  `audioEvent.audioPcm`: 16 kHz, signed 16-bit little-endian, mono. The simulator sends 100 ms
  frames from a desktop input device.
- Also in the SDK: `imuControl` with `IMU_DATA_REPORT` events, `setLocalStorage` and
  `getLocalStorage`, `updateImageRawData`. `@evenrealities/pretext` measures text in the G2 font.
- The app's web page is also a real touch page on the phone, inside the Even app.
- Network: fetch and WebSocket work. Origins must be listed in `app.json` under the `network`
  permission. Unverified on hardware: plain-http LAN or tailnet origins in a packaged build.

### From the field

From `docs/research/g2-gotchas.md`. Each says how far it is verified.

- Phone lock (Even docs, not verified by us): a QR sideload dies when the WebView backgrounds. On iOS, JS, timers and sockets may stop. On Android the page may cold start. Use a private `.ehpk` for anything that must survive a lock, and persist with `bridge.setLocalStorage`, not browser `localStorage`.
- Network whitelist (Even docs, not verified by us): one exact origin per entry, HTTPS, no wildcards or bare hosts, and a repack to change it. It is not a CORS bypass. Plain http is meant only for LAN dev.
- Permissions (Even docs, not verified by us): `g2-microphone` for the glasses mic and `phone-microphone` for the phone mic. Review flags unused permissions.
- Long press (verified in simulator 0.9.5): events 9 and 10 arrive as `sysEvent` on both list and text pages. The `context_menu` action sends `sysEvent` 4 on open and 5 on close. Even calls the gesture "tap then long press", the one that raises the OS menu. Whether a plain hold reaches the app is unverified on hardware, and the release can go missing.
- Bridge calls (Even plugin, not verified by us): one flaky BLE hop can hang a call for about 30 s. Serialize every call, storage included, and time each one out after a few seconds.
- Text brightness: `textColor` 0..4 on text containers (verified in typings). Adjacent levels barely differ on glasses (Even docs). Omitting it on upgrade keeps the current level.
- Contextual menu (verified in typings): `menuObject` takes up to 10 items with labels of 32 bytes or less. A rebuild without it clears the menu. Menu clicks bypass `isEventCapture`.
- Text page swipes (verified in simulator 0.9.5, `labs/menus.html`): on a capturing text container whose text fits, every swipe sends one `textEvent`, 2 for down and 1 for up, at either end and every time. When the text overflows, the firmware scrolls it a line per swipe, draws a scrollbar and tells the app nothing until the last line shows; then each further swipe down sends 2, and swiping back up scrolls silently again. So a page the app pages itself, and a text menu, must never overflow. Whether one long swipe on the ring sends one event or several is unverified on hardware.
- Text upgrades (verified in simulator 0.9.5): `textContainerUpgrade` takes `textColor` and re-levels a container in place, and text containers may overlap. The app uses neither while brightness steps are unverified on glasses.
- Mic toggles (verified in simulator 0.9.5, `labs/mic-toggle.html`): an `audioControl(true)` within about 100 ms of an `audioControl(false)` returning leaves the old capture running beside the new one, and both feed the app, so the audio comes out interleaved. Leave `MIC_SETTLE_MS` between them; the Even surface does. Unverified on hardware.
- Audio (verified in typings): `audioEvent.speakerRole` is `self`, `other` or `unknown`. It is an app-side guess and reads `unknown` on the phone mic.
- The firmware font silently skips glyphs it lacks (author's hardware experience, not verified by us). Measuring with `@evenrealities/pretext` shows missing glyphs at about 4 px against 20 for real ones.

## T3 Code facts

Verified against the T3 source and live servers 0.1.10 and 0.1.15 nightly. The server in
`.env.local` is the one to trust when the source and the server disagree.

- Origin: `~/.t3/userdata/server-runtime.json`. HTTP auth: `Authorization: Bearer <token>`.
  CORS allows any origin for bearer requests.
- Socket: `POST /api/auth/websocket-ticket/rpc` returns `{ticket}` (5 minutes), then
  `ws://host/ws?orchestrationProtocol=2&wsTicket=<ticket>`. Frames are JSON, one object or an
  array: `{"_tag":"Request","id","tag","payload","headers":[]}` out, `Chunk` and `Exit` in.
  Reply `{"_tag":"Ack","requestId"}` to every `Chunk` or the stream stalls. Ping every 20 s.
  `{"_tag":"Interrupt","requestId"}` ends a stream. The socket negotiates permessage-deflate.
- `orchestration.subscribeShell` streams projects and threads. `requestCompletionMarker: true`
  is needed to get the `synchronized` item. A snapshot with `resolvedRepositoryIdentityRoots`
  only refreshes projects. Thread shells carry `status` and `pendingRuntimeRequest {id, kind}`.
  `latestVisibleMessage` is always null. `omitIdleSubagents` cut the snapshot from 2.2 MB to
  290 KB here. Archived threads leave the shell; `orchestration.getArchivedShellSnapshot` lists them.
- Unseen: T3 Code marks a thread finished-unseen when its latest run completed after
  `lastVisitedAt` (never-visited threads do not count), and failed-unseen when it failed after
  that or was never visited. Interrupted and cancelled runs never count. `thread.visit` with
  `visitedAt` = the shell's `updatedAt` clears it; `thread.mark-unread` sets `lastVisitedAt` 1 ms
  before the completion.
- `orchestration.subscribeThread {threadId}` streams one thread's items. HTTP reads under
  `/api/orchestration/threads/:id` (`/transcript`, `/bounded`, `/history`) need the header
  `x-t3-orchestration-protocol: 2`. `THREAD_FEED_OPTIONS` and `BOUNDED_QUERY` in
  `src/t3/feed.ts` are the bounded, compact forms; `bun scripts/measure-feed.ts` measures them.
  `acceptCompactIds` shrinks the JSON but compresses worse, so it is off.
- Streaming text is one `message.updated` (`streaming: true`), then `text-delta` items with
  `target: "message"` and an `offset`. The last delta has `done: true`; no final
  `message.updated` follows.
- A runtime request links to its tool item: `nativeRequestRef.nativeId` equals the item's
  `nativeItemRef.nativeId`. Claude sends no file content for a write before it is approved.
- `orchestration.dispatchCommand` takes `message.dispatch`, `runtime-request.respond` and the
  rest of the command union in `packages/contracts/src/orchestrationV2.ts`.
  `orchestration.launchThread` starts a thread. `message.dispatch` needs `createdBy` and
  `creationSource`. With `dispatchMode: start_immediately` and `deliveryIntent: "auto"` (T3 Code's
  Enter key) a message to a running Claude turn steers it. The user message item's
  `inputIntent` says what happened: `turn_start`, `steer` or `queued_turn`. A queued message
  has no item until its run starts; its run carries `userMessageId`. `thread.stop` interrupts
  the run and holds the queue.
- The `t3` CLI (v0.1.0) has no `thread` command. `bun scripts/prove-live.ts` shows each
  command's effect on a demo thread instead.
- Pairing: `t3 pair` or `t3 auth pairing create` gives a one-time code, exchanged at
  `POST /oauth/token` for a bearer session that lasts 30 days and does not renew. `src/config`
  and `src/phone` own pairing and the phone page; see `docs/CONNECTING.md`.
- bob's T3 server is reachable on the tailnet at `https://bob.tail3b824a.ts.net` (Tailscale
  Serve, real certificate). Since 0.1.16 (2026-12-09) it listens on `127.0.0.1:3773` only, so
  `http://100.81.1.81:3773`, still in `app.json`, no longer answers. T3 may move again: a service
  on bob reads the address from `server-runtime.json` before every connect (`tailnet/origin.ts`)
  and never keeps a copy.
- T3 has no speech-to-text on the server.
- Claude auto-allows read-only shell commands. To force an approval in a demo thread, ask for a
  file write under `runtimeMode: "approval-required"`.
