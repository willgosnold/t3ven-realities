# Go live

From this repo to talking to your agents through the G2 glasses. Run bob's steps in
`~/Projects/t3ven-realities` on `main`. If a step shows something else, send us its number and what you saw.

## Before the glasses arrive

Pocket is the same HUD in a browser, on the Pixel or the laptop. It draws what the glasses will
show. On bob, do steps 1 and 2 below, then mount it beside T3, tailnet only:

    tailscale serve --bg --set-path /t3ven http://127.0.0.1:8792

With Tailscale on, Chrome opens `https://bob.tail3b824a.ts.net/t3ven/pocket.html`. On the Pixel,
Chrome's menu > Add to home screen makes it an app without the browser bar. Settings, on the pad,
is the phone page: pair there (step 10) and set up the ear (step 11). Its Hardware card holds
pocket's own answers, all true, since a browser is no guess; the glasses keep theirs apart. Its
Simulate group makes pocket behave like the bad case of a guess, to feel a fallback before the
glasses arrive. The pad takes tap, double tap, swipe and hold; a laptop's arrows, Enter, Escape and a held Space do the same. Words typed or
dictated into the field (Wispr Flow works there) wait on the confirm page like spoken ones.

T-3PO for Android is the other way in before the glasses: notifications for every waiting card
and a talk sheet on long-press power. It talks to the gateway that step 2 installs; build,
install and pair it with [ANDROID.md](ANDROID.md).

## On bob, once

1. **Update.** `git pull && bun install --ignore-scripts`.
2. **Services.** `scripts/services.sh install`, then ten seconds later `scripts/services.sh status`
   shows five `Active: active (running)` lines (ear, notifier, pocket, gateway, digest), then
   `ear       t3ven ear: connect with a WebSocket`, `notifier  {"status":"All clear"}` (or
   `N to look at`, one per thread waiting since it started), `pocket    HTTP 200` and
   `gateway   401 (401 without the secret is up)` and `digest    {"version":1,"t3":"live","model":"sonnet",...}`.
   All five restart after a crash and start at boot. Pocket rebuilds `dist/` each time it starts.
   The notifier and the digest get read-only T3 sessions, `t3ven-notify` and `t3ven-digest`, and
   the gateway one that can act, `t3ven-gateway`, each for 365 days. The ear corrects what it
   hears, and the digest writes each finished card, through this machine's Claude Code login
   (`ear: corrections by claude-haiku-5-5 at low effort` in the logs; the digest logs
   `model-failed` once if the CLI cannot start). Both models are rows of the phone page's
   Models section. Logs: `scripts/services.sh logs`. The lexicon (docs/EAR.md, Lexicon) rebuilds
   each night on `t3ven-lexicon.timer` with the notifier's read-only session; the first build
   probes every word and takes the longest, so start it now: `systemctl --user start t3ven-lexicon`.
   It prints counts only (`journalctl --user -u t3ven-lexicon`); the phone page's `Words` shows it.
3. **One address.** Mount both under T3's HTTPS name, tailnet only, then check them:

       tailscale serve --bg --set-path /ear http://127.0.0.1:8765
       tailscale serve --bg --set-path /even http://127.0.0.1:8791
       tailscale serve --bg --set-path /digest http://127.0.0.1:8794
       curl https://bob.tail3b824a.ts.net/even/widget
       bun scripts/ear-check.ts ear/fixtures/run-tests-commit.wav --url wss://bob.tail3b824a.ts.net/ear

   curl prints `{"status":"All clear"}`; ear-check ends `final  Run the tests again and commit if
   they pass.` `/ear` needs the ear's secret. `/even/notify` and `/even/widget`, which the Even app
   polls, show alert text to anyone on the tailnet. `/digest` answers only a token T3 lets read
   threads: `curl https://bob.tail3b824a.ts.net/digest/v1/status` prints counts, and
   `/digest/v1/digest` answers 401 without a token. `tailscale serve status` lists every path.
   Without `/digest` the glasses show each card's first lines, as before.
3b. **Reset T-3PO once.** A T-3PO started before this version keeps its old instructions, which
   ask the threads it launches for a `HUD:` block. Tap Reset T-3PO on the phone page's Models
   section; the fresh one runs prompt v6 on the old one's model.
3c. **Suggest next prompt.** Reply rows lead with T3 Code's suggestion, which is off by default.
   The phone page's Quick reply card says so when it is off. Turn it on in T3 Code: Settings,
   Labs, Suggest next prompt (or `"promptSuggestionsEnabled": true` in
   `~/.t3/userdata/settings.json`, which the server watches).

4. **Pack.** `bun scripts/pack.ts` says `not in the package` for the T3 token, the ear secret and
   the notifier token, lists 44 files from `widget/manifest.json` to `pocket/manifest.webmanifest`, and ends with
   `t3ven-0.2.0.ehpk (... bytes, dev.willgosnold.t3venrealities 0.2.0, min app 2.5.0)`.

## Your Even account, once

5. **Log in.** `bunx evenhub login` asks for your Even email and password. `bunx evenhub self-check`
   shows role 1, developer. If it shows 0, sign in once at hub.evenrealities.com/login.
6. **Upload.** `bunx evenhub create t3ven-0.2.0.ehpk --name "T3ven Realities" --tagline "Your T3 Code agents on your glasses"`.
   Then `bunx evenhub ls dev.willgosnold.t3venrealities` lists 0.2.0.
7. **Make it your beta.** Even's docs say a Private build never shows in the glasses menu and
   dies within five minutes of a phone lock. A beta has neither limit and needs no review.
   `bunx evenhub testers add <your Even email>`, accept the invite Even sends, then
   `bunx evenhub promote 0.2.0 --to beta`. `evenhub ls` shows beta; `evenhub testers`, Active.

## On the Pixel and the glasses

8. **Reach bob.** With Tailscale on, Chrome opens `https://bob.tail3b824a.ts.net/.well-known/t3/environment`
   as JSON with `"label":"bob"`. The Even app must be 2.5.0 or later, the firmware current.
9. **Install.** Force-quit and reopen the Even app. Me > Beta tester > T3ven Realities > Install
   (before step 7: Me > Apps > Private builds). Open it, allow what it asks, and tap **Enable**
   on the one-time notifications prompt. The glasses say `Not paired yet. Open T3ven on your
   phone`, and the phone shows `Pair with your T3 server`.
10. **Pair.** On bob: `t3 pair --scope orchestration:read --scope orchestration:operate`. On the
    phone, type `bob.tail3b824a.ts.net` as the address and paste only the printed `Token` as the
    code. Not the Pairing URL: it points at `http://100.81.1.81:3773`, where the app would then
    look for the ear. Tap Pair. The phone shows `bob`, `Live` and how many threads need you; the
    glasses show `1/N waiting  live` over a card, or `All clear`.
11. **The ear.** On bob: `bunx qrcode-terminal@0.12.0 < ~/.cache/t3ven-ear/secret`. Scan it with
    the Pixel camera and copy the text. On the phone page tap Ear > Set up, paste it as the
    shared secret, leave the address empty, Save. It reads `wss://bob.tail3b824a.ts.net/ear`.
12. **First card.** On bob: `bun scripts/demo.ts launch question`. Within about ten seconds a `?`
    card asks which color the demo should use. Swipe moves between cards. Tap it, tap `Answer`,
    tap `Red`. The card leaves, and the agent's reply comes back as a `+` card.
13. **First spoken steer.** On bob: `bun scripts/demo.ts launch busy`, eight 5-second steps. Swipe
    past the last card to `End of the deck` (or `All clear`), tap, scroll to `Working`, tap, tap
    the demo thread. Its ticker shows `Run: sleep 5; echo step N`. Hold the ring and say "Stop
    and reply done". If the hold opens the system menu, tap and pick `Talk` instead. Words appear
    as you speak; release or tap to stop. The strip reads `steer ->`; tap to send. The thread
    drops its steps and its reply comes back as a `+` page.
14. **First T-3PO request.** Double tap back to Now, swipe past the last card, hold, ask "Which
    projects do I have?" (or tap, `Talk to T-3PO`) and tap to send. The first time, the app makes
    T-3PO on Claude Opus 5.5 at medium; the phone page's `T-3PO model` changes it. A `+ T-3PO` card
    answers in a few short lines.
15. **Notifications.** Missed the prompt? Even app > Settings > General > Notifications >
    Glasses: turn on Glasses notifications, Sources > Plugins > T3ven Realities, and Display >
    Notification pop-ups. Leave the app, lock the phone, and on bob run
    `bun scripts/demo.ts launch finished`. Within 60 seconds the glasses show
    `+ t3ven demo:...` over `Demo finished.` `bun scripts/demo.ts cleanup` archives the demos.

To ship a change: bump `version` in `app.json`, `bun scripts/pack.ts`, `bunx evenhub upload t3ven-<version>.ehpk -m "<what>"`,
`bunx evenhub promote <version> --to beta`, reinstall. To undo bob's side: `scripts/services.sh remove`,
then `tailscale serve --https=443 --set-path /ear off` and the same for `/even`, `/digest`, `/t3ven` and,
if you mounted the gateway for Android, its path.

## Hardware checks

First, the **first-day check**. On the phone page, Hardware > Run the check. The glasses walk
six steps in about a minute: hold the ring and let go, watch two timings, and answer two
questions by tap. It sets the Hardware switches itself, and the phone shows a table under Last
check. Tap Copy the table and paste it into an issue on this repo. Run it again with the temple
instead of the ring if the two may differ.

Then these by hand. Fill in the last column and paste the table under the first.

| Check | How | Send back | Result |
|---|---|---|---|
| Even app restart | Force-quit the Even app, reopen, open T3ven | Still paired? Which screen? | |
| Phone lock | Open a busy thread, lock 5 min, unlock | Same screen? Pairing screen flash? Ticker moving? | |
| Notify while locked | Step 15 locked, then again with another app open | Arrived? Seconds after the thread ended? What a tap did | |
| Canvas bench | `bun run dev`, then `bunx evenhub qr --url "http://100.81.1.81:5173/labs/canvas.html?mode=bench"`; scan from the Even Hub tab's developer section; wait 10 s | `TILE`, `FRAME`, `TEXT` and `EST` | |

More: [pairing after day one](CONNECTING.md), [the ear](EAR.md), [why notifications work this way](research/notifications.md).
