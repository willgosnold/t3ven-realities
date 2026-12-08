# T-3PO for Android

A small app for the phone in your pocket. It tells you when a T3 Code thread needs you, and you
answer or start work by voice from anywhere on the phone. It talks only to the gateway on bob,
which holds all of the T3 protocol.

    phone (android/)  --HTTPS, bearer secret-->  gateway/ on bob  --T3 socket-->  T3 Code

## What it does

| Slice | How you reach it | State |
|---|---|---|
| Card notifications | One per waiting card: `+ project: title`, the outcome lines expanded, buttons `Send "<suggestion>"`, `Reply` (or `Answer`), `Settle`. A tap opens the talk sheet for that thread. | Built, unit-tested, never run on a phone |
| Talk to T-3PO | Long-press power (as the digital assistant), the Quick Settings tile, the launcher shortcut, or `Talk` on the main screen | Built, never run on a phone |
| Share target | Share text or a link from any app, pick T-3PO or a waiting thread, then confirm on the talk sheet | Built, never run on a phone |
| Speak outcomes | Settings switch, off by default. Reads a new finish's outcome lines aloud when headphones are connected. | Built, never run on a phone |
| Main screen | Settings (gateway, secret by pair link, the switches) and a WebView on the pocket page | Built, never run on a phone |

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

    bun gateway/pair.ts https://bob.tail3b824a.ts.net/t3po

This prints `t3po://pair?gateway=...&secret=...`, and a QR when `qrencode` is installed. Scan it
with the camera, which should offer to open T-3PO. If it only shows text, copy it and tap
`Paste pair link` in Settings. Save checks the gateway and says how many threads wait.

## Make it the assistant

- Settings > Apps > Default apps > Digital assistant app > T-3PO.
- Settings > System > Gestures > Press and hold power button > Digital assistant.
- Quick Settings: edit the tiles and drag `Talk to T-3PO` in.
- Launcher: long-press the T-3PO icon for `Talk to T-3PO`, and drag it to the home screen.

## API, version 1

Every request carries `Authorization: Bearer <secret>`. Thread actions take `{"text": "..."}`
(snooze takes `{"hours": n}` or `{"until": iso}`) and answer `{threadId, result}`.

| Call | Does |
|---|---|
| `GET /v1/deck` | `{version: 1, cards, working, t3}`. Cards in the glasses' deck order. Each has `id, project, title, kind, glyph, lines, suggestion, stoppedAt`. `kind` is `asking`, `approval`, `failed`, `finished` or `seen`. |
| `GET /v1/events` | Server-sent events: a `deck` event at once and on every change, and a keep-alive comment every 15 s |
| `POST /v1/threads/:id/say` | Sends words, with the HUD suffix. `result`: `steered`, `started`, `queued`, or `sent` when T3 did not say in time |
| `POST /v1/threads/:id/answer` | Answers the thread's question. `409` when none waits or the words fit no option |
| `POST /v1/threads/:id/snooze`, `/settle` | `result`: `snoozed` (with `until`) or `settled` |
| `POST /v1/t3po/say` | Finds or makes T-3PO, then sends. Adds `created` |

A card joins the deck only once the gateway has read the thread's latest stop. The first
notification therefore already carries the outcome, and that text is what the Even app mirrors.

## Proof so far

- Gateway: `bun test gateway` runs against `scripts/fake-t3.ts`.
  [`docs/shots/android/gateway-live.txt`](shots/android/gateway-live.txt) is a run against bob's
  T3 with one demo thread (`bun scripts/gateway-live.ts`). The say landed in the running turn as
  `steered`, and the deck event with the finished card came 86 ms after T3's completion time (one sample).
- App: 22 JVM unit tests cover the deck decoding, the event-stream parser, which notifications
  to post, update, ring or cancel, what is spoken, the notification's words and buttons, pair
  links and shared text. `aapt2` and `apksigner` confirm the APK's manifest and signature.

## Never run on a device

There is no emulator on bob. The emulator and the smallest ATD image that meets minSdk 33 are a
935 MB download before unpacking, and the toolchain already used about 1.9 GB of the 3 GB budget.
So none of these has run on a device: installing the APK, the foreground service and its stream,
notification layout, inline reply and buttons, the talk sheet and the recogniser, long-press power,
the tile, the shortcut, the share sheet, text-to-speech, the WebView, and pairing from the camera.
Check them in this order on the Pixel:

1. Install, open, pair by pasting the link. Save says `Connected`.
2. Launch a demo thread at the desk. A notification arrives when it finishes, with its outcome.
3. Tap `Reply`, type, send. The thread starts, and the notification says `Started`.
4. Hold power. The sheet opens and listens. Speak, then tap `Send`.
5. Lock the phone for 10 minutes, finish a thread, and see that the alert still arrives.

Each guess, with its fallback:

| Guess | If wrong | Fallback |
|---|---|---|
| An app with an `ASSIST` activity is offered as the digital assistant and opens on long-press power | Hold power does nothing for T-3PO | The tile, the shortcut and `Talk` on the main screen |
| The Pixel has an on-device recogniser for `createOnDeviceSpeechRecognizer` | The sheet uses the default recogniser, or says there is none | Type on the sheet |
| A `specialUse` foreground service keeps its socket through Doze | Alerts come late after the phone sleeps | Even Hub notifications from the notifier; reopening the app reconnects at once |
| The camera opens a `t3po://` link from a QR | It shows text only | Copy it and `Paste pair link` |
| Tailscale Serve streams server-sent events without buffering | Deck events arrive late or in bursts | Mount it on its own port, or poll `/v1/deck` |
