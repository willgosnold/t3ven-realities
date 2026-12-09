# T-3PO for Android

A small app for the phone in your pocket. It tells you when a T3 Code thread needs you, and you
answer or start work by voice from anywhere on the phone. It talks only to the gateway on bob,
which holds all of the T3 protocol.

    phone (android/)  --HTTPS over the tailnet-->  gateway/ on bob  --T3 socket-->  T3 Code

## What it does

| Slice | How you reach it | State |
|---|---|---|
| Card notifications | One per waiting card: `+ project: title`, the outcome lines expanded, buttons `Send "<suggestion>"`, `Reply` (or `Answer`), `Settle`. A tap opens the talk sheet for that thread. | Emulator: post, expand, Settle, inline Reply, back after a reboot |
| Talk to T-3PO | Long-press power (as the digital assistant), the Quick Settings tile, the launcher shortcut, or `Talk` on the main screen | Emulator: every entry opens the sheet and a typed send lands. Speech never heard a voice |
| Share target | Share text or a link from any app, pick T-3PO or a waiting thread, then confirm on the talk sheet | Emulator: shared, confirmed, sent |
| Speak outcomes | Settings switch, off by default. Reads a new finish's outcome lines aloud when headphones are connected. | Never run: needs headphones and a voice |
| Main screen | Settings (gateway address, filled in; a secret only off the tailnet; the switches) and a WebView on the pocket page | Emulator: paired by link, WebView loads its URL |

The talk sheet follows the glasses' confirm rule. It listens with the phone's own recogniser
(on-device when the phone has one), shows the words as they come, and stops at silence. Nothing
goes out until you tap `Send`, and `Speak` records over it. You can also type. A sheet opened from
a question card answers it: words that name an option pick that option.

Notification channels: `Asking or failed` rings, `Finished` makes a sound, `Seen at the desk`
is silent, and `Connection` holds the ongoing line (`2 waiting. 3 working.`). Tune each one in
Android's settings for the app.

## Build

On bob, with the SDK this PR installed under `~/Android/Sdk` (JDK 17 from apt):

    cd android
    ANDROID_HOME=~/Android/Sdk ./gradlew testDebugUnitTest assembleDebug
    ./gradlew --stop          # the daemon holds about 1 GB; stop it when done

The APK is `android/app/build/outputs/apk/debug/app-debug.apk`. CI's `android` job builds the same
APK and uploads it as the `t3po-debug-apk` artifact on every PR.

The app speaks HTTPS only, so a bearer secret, when there is one, never crosses plain http. A debug build also allows
http to `10.0.2.2`, the emulator's view of its host, where the emulator test runs the gateway
(`android/app/src/debug/res/xml/network_security_config.xml`). Nothing else gets cleartext.

A debug APK is signed with the key of the machine that built it. A CI APK and a bob APK do not
update each other. Pick one source and stay on it, or uninstall first and pair again.

## Install on the Pixel

1. Get the APK onto the phone: the CI artifact (unzip it), or `scp` it from bob.
2. Open it. Android asks once to allow installs from that app (Files or Chrome). Allow, then install.
   With USB debugging on: `adb install -r app-debug.apk`.
3. Open T-3PO and allow notifications.

## Run the gateway

On bob, after the merge: `scripts/services.sh install` writes `~/.config/t3ven/gateway.env`
(the gateway's own T3 session, `orchestration:read` and `orchestration:operate`, labelled
`t3ven-gateway`) and starts `t3ven-gateway` on `127.0.0.1:8793`. The secret is created on first
run in `~/.config/t3ven/gateway-secret` (mode 600). The orchestrator mounts it under Tailscale
Serve, for example at `https://bob.tail3b824a.ts.net/t3po`. The gateway routes on whatever
follows `/v1/`, so the mount may strip its path or keep it.

In a dev checkout, `bun gateway/main.ts` sees and touches only this checkout's demo threads and
talks to the demo-tagged T-3PO. The service sets `T3VEN_GATEWAY_ALL=1` to lift that fence.

## Pair the phone

Nothing to pair over the tailnet. Settings opens with `https://bob.tail3b824a.ts.net/t3po` as the
gateway address and the secret empty; tap Save. Tailscale Serve tells the gateway the request is
from your login, and the gateway lets it in (`tailnet/trust.ts`, `docs/GO-LIVE.md`). Save checks
the gateway and says how many threads wait, or `The gateway did not vouch for you over the
tailnet` when Tailscale is off.

Off the tailnet, or by choice, the secret still works:

    bun gateway/pair.ts https://bob.tail3b824a.ts.net/t3po

This prints `t3po://pair?gateway=...&secret=...`, and a QR when `qrencode` is installed. Scan it
with the camera, which should offer to open T-3PO. If it only shows text, copy it and tap
`Paste pair link` in Settings.

## Make it the assistant

- Settings > Apps > Default apps > Digital assistant app > T-3PO.
- Settings > System > Gestures > Press and hold power button > Digital assistant.
- Quick Settings: edit the tiles and drag `Talk to T-3PO` in.
- Launcher: long-press the T-3PO icon for `Talk to T-3PO`, and drag it to the home screen.

## API, version 1

Every request comes from the operator's login through Tailscale Serve, or carries
`Authorization: Bearer <secret>`. Anything else, and Funnel traffic always, gets `401`. Thread actions take `{"text": "..."}`
(snooze takes `{"hours": n}` or `{"until": iso}`) and answer `{threadId, result}`.

| Call | Does |
|---|---|
| `GET /v1/deck` | `{version: 1, cards, working, t3}`. Cards in the glasses' deck order. Each has `id, project, machine, title, kind, glyph, lines, suggestion, stoppedAt`. `machine` names the T3 server the thread lives on while the deck holds more than one, else null; the app shows `project: title on machine`. `lines` are the question, the error, or the digest service's lines for the turn (`docs/DIGEST.md`), else the reply's first lines until the digest comes or when the service is down; a change sends a new `deck` event. `suggestion` is T3 Code's suggested reply, the only suggested reply there is. `kind` is `asking`, `approval`, `failed`, `finished` or `seen`. |
| `GET /v1/events` | Server-sent events: a `deck` event at once and on every change, and a keep-alive comment every 15 s |
| `POST /v1/threads/:id/say` | Sends the words as said, with nothing added. `result`: `steered`, `started`, `queued`, or `sent` when T3 did not say in time |
| `POST /v1/threads/:id/answer` | Answers the thread's question. `409` when none waits or the words fit no option |
| `POST /v1/threads/:id/snooze`, `/settle` | `result`: `snoozed` (with `until`) or `settled` |
| `POST /v1/t3po/say` | Finds or makes T-3PO, then sends. Adds `created`. A T-3PO made just now gets the words queued behind its first turn |
| `POST /v1/threads/:id/move` | Takes `{"to": "<machine>"}`, a label or id from the deck, and moves the thread there as T3 Code's Move does (`docs/MACHINES.md`). `result`: `moved` (with `to` and `movedThreadId`) or `moving`; `409` with T3's reason when it refuses |
| `POST /v1/t3po/undo` | T-3PO's own Undo: stops and archives what its latest run launched, on whichever machine. `{undone: [{threadId, title, machine}]}` |
| `GET /v1/wake`, `PUT /v1/wake` | The wake phrases, `{phrases}` (`docs/WAKE.md`) |
| `POST /v1/say` | The door for desk tools: routes dictated text by the wake phrases. `{routed, text, sent}`; with `none` it sends nothing. Takes `text/plain` too |

A card joins the deck only once the gateway has read the thread's latest stop. The first
notification therefore already carries the outcome, and that text is what the Even app mirrors.

## Proof so far

- Gateway: `bun test gateway` against `scripts/fake-t3.ts`, and
  [`docs/shots/android/gateway-live.txt`](shots/android/gateway-live.txt) against bob's T3 with one
  demo thread (`bun scripts/gateway-live.ts`). The say landed in the running turn as `steered`, and
  the deck event with the finished card came 86 ms after T3's completion time (one sample).
- App on an emulator: `.github/workflows/android-emulator.yml` runs `android/e2e/run.sh` on an
  API 34 AOSP image for every change under `android/` or `gateway/`. It starts the fake T3 and the
  gateway on the runner, installs the debug APK, pairs through the same `t3po://pair` link the
  operator scans (gateway at `10.0.2.2`), and drives the phone with `adb`. It allows notifications
  at the prompt, waits for a card that arrives while connected, expands the question card, presses
  `Settle` and checks the gateway settled it, and sends an inline `Reply`. It opens the talk sheet
  from the shortcut, the `ASSIST` intent, long-press power as the assistant, and the tile, and
  shares a link in. It reboots the device and sees the cards come back, and checks that nothing
  crashed. Screenshots are in the `android-e2e` artifact and under `docs/shots/android/`.
  `bash android/e2e/run.sh` runs the same thing against any emulator.
- App logic: 22 JVM unit tests (deck decoding, event-stream parser, which notifications post,
  update, ring or cancel, speech, button words, pair links, shared text).

## Still unproven

- Speech recognition. An AOSP image has no recogniser, and the sheet says so. A Google APIs image
  has one but no on-device model and no microphone audio. The sheet falls back from the on-device
  recogniser to the regular one, listens, and says `Nothing heard`. A real voice never reached it.
- Spoken outcomes, which need headphones.
- Everything on the Pixel itself: Doze over hours with the screen off, the camera opening a
  `t3po://` QR, and Tailscale Serve streaming the events unbuffered.

| Guess | If wrong | Fallback |
|---|---|---|
| The Pixel's recogniser hears the operator in the sheet | No words appear | Type on the sheet |
| A `specialUse` foreground service keeps its socket through Doze | Alerts come late after the phone sleeps | Even Hub notifications from the notifier; opening the app reconnects at once |
| The camera opens a `t3po://` link from a QR | It shows text only | Copy it and `Paste pair link` |
| Tailscale Serve streams server-sent events without buffering | Deck events arrive late or in bursts | Mount it on its own port, or poll `/v1/deck` |

## Bugs the emulator found

1. The service crashed on every start: its network callback needs `ACCESS_NETWORK_STATE`.
2. Cards posted before the notification prompt was answered were dropped by Android and never
   posted again. The service now holds them until notifications are allowed.
3. An on-device recogniser without a language model failed with `error 13`. The sheet now falls
   back to the regular recogniser, asks for the model, and puts every error in words.
4. A server clock ahead of the phone made cards read "in 2m". A stop's time is now never later
   than the phone's clock.
5. A shell-sent `BOOT_COMPLETED` cannot start a foreground service, and that would have crashed the
   app. The start is now caught; a real reboot starts the stream (proven by rebooting the emulator).
