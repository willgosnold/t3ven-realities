# Go live

From this repo to talking to your agents through the G2 glasses. Run bob's steps in
`~/Projects/t3ven-realities` on `main`. If a step shows something else, send us its number and what you saw.

## Before the glasses arrive

Open `https://bob.tail3b824a.ts.net/t3ven/pocket.html` in Chrome on the Pixel or the laptop, with
Tailscale on. It goes straight to the deck: nothing to pair, paste or scan.

Pocket is the same HUD in a browser. It draws what the glasses will show. On the Pixel, Chrome's
menu > Add to home screen makes it an app without the browser bar. Settings, on the pad, is the
phone page; it reads `Connected over your tailnet as <your login>`. Its Hardware card holds
pocket's own answers, all true, since a browser is no guess; the glasses keep theirs apart. Its
Simulate group makes pocket behave like the bad case of a guess, to feel a fallback before the
glasses arrive: Repeat swipes sends each swipe as three events with a scroll after every page,
as other apps report of the glasses; with A long swipe moves further off, a swipe still moves one row. The pad takes tap, double tap, swipe and hold, and a swipe dragged on steps again every 80 px, back as well as on; a laptop's arrows, Enter, Escape and a held Space do the same. Words typed or
dictated into the field (Wispr Flow works there) wait on the confirm page like spoken ones.

**Read a thread back.** Open a card, then swipe back (down on the pad, or drag down): each swipe
opens the message before, your own led by `You:`, each turn's final reply, its age in the strip.
Swipe on to read forward and past the newest to come home, or tap and pick `Latest`. Older
turns load as you near them; on a long thread you may see `Loading earlier...` for a moment.
Tell us how long it shows on the Pixel: that is the row `An older page reads quickly from the
phone` in [ASSUMPTIONS.md](ASSUMPTIONS.md).

T-3PO for Android is the other way in before the glasses: notifications for every waiting card
and a talk sheet on long-press power. Chrome on the Pixel downloads it from
`https://bob.tail3b824a.ts.net/apk/t3po.apk`; install it ([ANDROID.md](ANDROID.md)) and tap Save:
the gateway address is filled in, and it needs no secret over the tailnet.

**Teach the ear your voice.** Open `https://bob.tail3b824a.ts.net/ear/record` in Chrome on the
Pixel. It asks for nothing over the tailnet. The first round is 40 fixed sentences: tap, read,
tap, about three minutes. Then tap **Your words** for the second: 30 sentences made from your own
lexicon, the words it has only guessed first, and its end says what the round taught. Another
round takes the next words. Pocket's Settings > **See words** shows what the ear knows and how it
mishears it ([EAR.md](EAR.md), Record your own voice). The recordings stay on bob.

**Why nothing asks for a secret.** The tailnet is the trust boundary. Tailscale Serve stamps each
request from your login with `Tailscale-User-Login`, and every service here (pocket, the ear, the
gateway, the digest) lets that login in with no secret. Funnel traffic never gets in. A page on a
website you visit cannot use your login. A request with no login still needs the old secret or
code, so everything below keeps working off the tailnet. The login is the one Tailscale reports for
bob; `~/.config/t3ven/tailnet.json` (`{"login": "...", "origins": ["..."]}`) overrides it, and
`{"login": ""}` turns this off. A page on an origin bob does not know, such as the Even app's
before anyone has seen it, is refused even with your login. Pocket's Settings then reads `bob
refused a page from <origin>. Allow it?`; one tap adds the origin to `tailnet.json`, and every
service takes it at once. Only your own page can allow one, so a refused page cannot allow itself. A process on bob can forge the header; bob is yours, so that is
accepted. Each browser gets one T3 session, labelled `t3ven-pocket-<device>` (or `t3ven-glasses-`)
in `t3 auth session list`, with `orchestration:read` and `orchestration:operate`; it renews itself.

## On bob, once

1. **Update.** `git pull && bun install --ignore-scripts`. After this first time, one command does
   every update: `scripts/deploy.sh` (To ship a change, below).
2. **Services.** `scripts/services.sh install`, then ten seconds later `scripts/services.sh status`
   shows five `Active: active (running)` lines (ear, notifier, pocket, gateway, digest) and the
   lexicon and correction-probe timers' `Active: active (waiting)` with their next `Trigger:`, then
   `ear       t3ven ear: connect with a WebSocket`, `pocket    HTTP 200`, then
   `notifier  answers; holds T3 (for 8 s)` and the same for the gateway and the digest, and the
   digest's counts. All five restart after a crash and start at boot. The services hold no copy
   of T3's address: each unit names T3's runtime file (`~/.t3/userdata/server-runtime.json`), and
   each service reads it before every connect, so T3 can move to another address or port without
   anyone touching them. A service that has lost T3 says `has NO T3 for ...` with why, and the
   phone page names it after 30 s. Pocket rebuilds `dist/` each time it starts.
   The notifier and the digest get read-only T3 sessions, `t3ven-notify` and `t3ven-digest`, and
   the gateway one that can act, `t3ven-gateway`, each for 365 days. The notifier and the digest
   also get `t3ven-notify-machines` and `t3ven-digest-machines`, which may list bob's links and ask
   a linked machine for a one-time credential (step 16); an install over an older one adds them to
   the env files it already wrote. The ear corrects what it
   hears, and the digest writes each finished card, through this machine's Claude Code login
   (`ear: corrections by claude-haiku-5-5 at low effort` in the logs; the digest logs
   `model-failed` once if the CLI cannot start). Both models are rows of the phone page's
   Models section, beside Speech to text (the ear, or T3 Code's own) and the parts with no
   choice, which the ear reports. The digest keeps its digests in `~/.config/t3ven/digests.json`,
   so a restart writes no card again. Logs: `scripts/services.sh logs`. The lexicon (docs/EAR.md, Lexicon) rebuilds
   each night on `t3ven-lexicon.timer` with the notifier's read-only session; the first build
   probes every word and takes the longest, so start it now: `systemctl --user start t3ven-lexicon`.
   It prints counts only (`journalctl --user -u t3ven-lexicon`); the phone page's `Words` shows it.
   `t3ven-correction-probe.timer` times three corrections each hour on public sentences, so the
   phone page's Voice correction row and `bun scripts/correction-report.ts` have numbers before
   you speak (docs/EAR.md, Correction timing).
3. **One address.** Mount every service under T3's HTTPS name, tailnet only, then check them:

       tailscale serve --bg --set-path /ear http://127.0.0.1:8765
       tailscale serve --bg --set-path /even http://127.0.0.1:8791
       tailscale serve --bg --set-path /t3ven http://127.0.0.1:8792
       tailscale serve --bg --set-path /t3po http://127.0.0.1:8793
       tailscale serve --bg --set-path /digest http://127.0.0.1:8794
       mkdir -p ~/.local/share/t3ven/apk && tailscale serve --bg --set-path /apk/ ~/.local/share/t3ven/apk
       curl https://bob.tail3b824a.ts.net/even/widget
       bun scripts/ear-check.ts ear/fixtures/run-tests-commit.wav --url wss://bob.tail3b824a.ts.net/ear

   curl prints `{"status":"All clear"}`; ear-check ends `final  Run the tests again and commit if
   they pass.` `/ear` needs the ear's secret, except from your login over the tailnet. `/even/widget`, which the Even app
   polls, shows a count to anyone on the tailnet. `/even/notify` gives alerts only to your login: a poll takes them
   off the queue, so `curl -X POST https://bob.tail3b824a.ts.net/even/notify` from a tagged machine answers 401, and
   the notifier logs `even-poll-refused` with the reason. If the Even app's poll is refused for its origin,
   pocket's Settings says so with one tap to allow it. `/digest` answers only a token T3 lets read
   threads, or your login over the tailnet: `curl https://bob.tail3b824a.ts.net/digest/v1/status`
   prints counts, and `curl http://127.0.0.1:8794/v1/digest` answers 401 without a token. `tailscale serve status` lists `/`, `/ear`, `/even`, `/t3ven`, `/t3po`, `/digest` and `/apk/`.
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
   on the one-time notifications prompt. The phone page connects over your tailnet at once
   (step 10); without Tailscale the glasses say `Not paired yet. Open T3ven on your phone`.
10. **Pair: nothing to do.** With Tailscale on the phone, the phone page connects by itself and
    reads `Connected over your tailnet as <your login>`, `bob`, `Live` and how many threads need
    you; the glasses show `1/N waiting  live` over a card, or `All clear`. If it shows the form
    instead, the Even app's page may come from an origin bob does not know (`docs/ASSUMPTIONS.md`).
    Open pocket's Settings on the Pixel: it reads `bob refused a page from <origin>. Allow it?`.
    Tap Allow it, then tap Pair with the address alone on the phone page. If pocket shows no such
    line, on bob run `t3 pair --scope orchestration:read --scope orchestration:operate` and paste
    only the printed `Token` as the code, with `bob.tail3b824a.ts.net` as the address.
11. **The ear: nothing to do.** The phone page's Ear row reads `wss://bob.tail3b824a.ts.net/ear ·
    Connected over your tailnet`; Test the ear answers in milliseconds. Off the tailnet, Ear > Edit
    takes the secret (`~/.cache/t3ven-ear/secret` on bob).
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
    `+ t3ven demo:...` over `Demo finished.` If nothing comes, pocket's Settings says whether bob
    refused the Even app's poll, with one tap to allow it. `bun scripts/demo.ts cleanup` archives
    the demos.

## Your other machines, once each

16. **Link bob to each machine.** Do this in T3 Code, once per machine whose threads the glasses
    should show (elitebook, the MacBook). Nothing of ours runs on the machine.
    - On the machine, in T3 Code: Settings > Labs > **Linked environments** on.
    - On bob, in T3 Code connected to bob: Settings > Labs > **Linked environments** on.
    - Still on bob: Settings > Connections > **Link bob to another machine**, pick the machine (or
      enter its address, such as `https://elitebook.tail3b824a.ts.net`), at full access, the
      highest level. When the machine already links to bob at full access, T3 fetches the code itself;
      otherwise run `t3 pair` on the machine and paste its code into T3 Code, not here.
    - To move a thread from the machine to bob (`Move to bob` on its card), the machine links to
      bob too: on the machine, Settings > Connections > **Link to another machine**, pick bob, at
      full access. T3 moves a thread only over its own machine's links.

    Then open pocket's Settings, or the phone page in the Even app: the **Machines** card lists the
    machine as `Connected` within a minute, and its cards join Now, each naming its machine. bob's
    pocket service asks bob's T3 for a one-time credential from the machine; `t3 auth session
    list` on bob shows its own session as `t3ven-machines`, and the machine's Connections list
    shows the glasses as `T3ven glasses` (or `T3ven pocket`). A machine shut for the night reads
    `Asleep since <time>`, and its cards come back when it wakes. `Refused` says what to fix.
    The digest and the notifier find the link within two minutes, with no restart: the machine's
    Connections list shows `t3ven-digest` and `t3ven-notify`, each via bob and read only, and
    `scripts/services.sh status` counts it in the digest's `"machines":1`. Its cards then lead
    with their digests, and its stops notify, each naming the machine.
    T-3PO starts work there when the words name it, or name a project only it has; press Reset
    T-3PO on the phone page once, so T-3PO has the instructions that know the machines (v7). The
    gateway lists the same machines for T-3PO for Android once `scripts/services.sh install` has
    given it its hub session (`T3VEN_HUB_TOKEN` in `gateway.env`) and it restarts.
    The packaged glasses app reaches only addresses in `app.json`: bob's and elitebook's are
    there. For another, such as the MacBook, add its `https://<name>.tail3b824a.ts.net` to
    `app.json` and to `ALLOWED_ORIGINS` in `src/config/pairing.ts`, then ship the glasses app
    (below). Pocket reaches any address as it is. More: [MACHINES.md](MACHINES.md).

To ship a change to bob, after each merge: `scripts/deploy.sh` in `~/Projects/t3ven-realities`.
It pulls, installs, restarts only the services whose code or unit changed, and waits until each is
active and answers; then it rebuilds the APK at `https://bob.tail3b824a.ts.net/apk/t3po.apk` when
`android/` changed, and the maps at `https://bob.tail3b824a.ts.net/apk/map/` when
`docs/map/src` changed. One line per step says what it did or why it skipped, and it exits
non-zero if a unit is not active at the end. Its first run restarts and rebuilds everything once,
since nothing records what is running yet. `scripts/deploy.sh --dry-run` prints the plan and
changes nothing. To ship the glasses app: bump `version` in `app.json`, `bun scripts/pack.ts`,
`bunx evenhub upload t3ven-<version>.ehpk -m "<what>"`, `bunx evenhub promote <version> --to beta`,
reinstall. To undo bob's side: `scripts/services.sh remove`.
It stops and deletes the units, then prints what stays with the command that ends each: a
`t3 auth session revoke` for every t3ven session (the notifier's, the gateway's, the digest's and
each device pocket paired), an `rm` for every env file and secret, and the Serve paths to turn off
(`tailscale serve --https=443 --set-path /ear off`, and the same for `/even`, `/digest`, `/t3ven`
and the gateway's path if you mounted it).

## Hardware checks

First, the **first-day check**. On the phone page, Hardware > Run the check. The glasses walk
eight steps in about two minutes: hold the ring and let go, watch two timings, answer two
questions by tap, swipe three times short and three times long towards the next line, and talk
for a minute. If the swipes find that a long swipe sends more events, a long swipe moves further
from then on. It sets the Hardware switches itself, and the phone shows a table under Last
check. Its last row says whether bob refused this app's requests over your tailnet, read from bob
when the table is drawn. Tap Copy the table and paste it into an issue on this repo. Run it again with the temple
instead of the ring if the two may differ.

Then these by hand. Fill in the last column and paste the table under the first.

| Check | How | Send back | Result |
|---|---|---|---|
| Even app restart | Force-quit the Even app, reopen, open T3ven | Still paired? Which screen? | |
| Phone lock | Open a busy thread, lock 5 min, unlock | Same screen? Pairing screen flash? Ticker moving? | |
| Notify while locked | Step 15 locked, then again with another app open | Arrived? Seconds after the thread ended? What a tap did | |
| Canvas bench | `bun run dev`, then `bunx evenhub qr --url "http://100.81.1.81:5173/labs/canvas.html?mode=bench"`; scan from the Even Hub tab's developer section; wait 10 s | `TILE`, `FRAME`, `TEXT` and `EST` | |

More: [pairing after day one](CONNECTING.md), [the ear](EAR.md), [why notifications work this way](research/notifications.md).
