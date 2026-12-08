# T-3PO for Android

A phone app that mirrors Now as notifications and talks to T-3PO from anywhere on the phone. It
talks only to the gateway on bob (`gateway/`), which holds the T3 protocol. `docs/ANDROID.md` is
the full story.

## Sub-features

- `android-pair`: over the tailnet the filled-in gateway address alone connects it (`tailnet/trust.ts`);
  elsewhere the `t3po://pair?gateway=...&secret=...` link pairs it; Settings says `Connected.`
- `android-cards`: one notification per waiting card, expanded with its outcome lines, buttons
  `Send "<suggestion>"`, `Reply` or `Answer`, and `Settle`.
- `android-settle`, `android-reply`: Settle and an inline Reply reach the gateway, and the card leaves.
- `android-talk`: the talk sheet from the launcher shortcut, the `ASSIST` intent (long-press power
  as the assistant), the Quick Settings tile and the share target; typed words reach T-3PO.
- `android-boot`: after a reboot the cards come back.
- `gateway`: `/v1/deck`, `/v1/events`, `/v1/t3po/say`, `/v1/threads/:id/{say,answer,snooze,settle}`
  for the operator's login through Tailscale Serve, or a bearer secret (`gateway/gateway.ts`).

## How to get to it (user POV)

- Install the APK and tap Save: the address is filled in. Off the tailnet, pair by scanning
  `bun gateway/pair.ts https://bob.tail3b824a.ts.net/t3po` (`docs/ANDROID.md`). Then notifications arrive; long-press power or the tile opens the talk sheet.

## Driving it

Not a `verify.ts` journey: it runs on an Android emulator with `adb`. CI's `android-emulator`
workflow runs it on every change under `android/`, `gateway/` or `scripts/fake-t3.ts`, on an API 34
AOSP image, and uploads `android/e2e/out/` as the `android-e2e` artifact. On bob, with the SDK in
`~/Android/Sdk` and the AVD `t3po34` (google_apis, KVM):

    export PATH=$HOME/Android/Sdk/platform-tools:$HOME/Android/Sdk/emulator:$PATH
    (cd android && ANDROID_HOME=~/Android/Sdk ./gradlew assembleDebug && ./gradlew --stop)
    emulator -avd t3po34 -no-window -gpu swiftshader_indirect -no-snapshot -noaudio -no-boot-anim &
    adb wait-for-device; until [ "$(adb shell getprop sys.boot_completed)" = 1 ]; do sleep 2; done
    bash android/e2e/run.sh          # ends non-zero on any FAIL line; android/e2e/out/steps.txt
    adb emu kill

Preconditions: the debug APK built, an emulator booted, `bun`, `node`, `python3`. The script
starts the fake T3 on 14999 and the gateway on 18793 (`E2E_FAKE_PORT`, `E2E_GATEWAY_PORT`), so
it never meets bob's services on 8792 and 8793.

- **Gateway up.** `/v1/deck` answers 401 without the secret.
- **Install and pair.** The APK installs, notifications are allowed at the prompt, the pair link
  pairs, Settings say `Connected.`
- **Cards.** Five or more cards post; the `fake-streaming` card arrives when that thread stops.
- **Question card.** Expanded, it offers `Answer`.
- **Settle.** The gateway logs `thread.settle`, and the card leaves the phone.
- **Reply.** A finished card's `Reply`, typed and sent: the gateway logs `thread.say` or `thread.answer`.
- **Talk sheet.** From the shortcut, the `ASSIST` intent, long-press power and the tile; typed
  words: the gateway logs `t3po.say`. A share lists T-3PO once and sends.
- **Reboot.** After `adb reboot`, three or more cards come back; `crash.txt` is empty.
- **Proof.** `android/e2e/out/steps.txt` (`ok` and `FAIL` lines) and `01` to `15` PNGs; the CI
  artifact `android-e2e`. Shots of a CI run live in `docs/shots/android/`.

## Gotchas

- The script never boots an emulator; one must be up. It reboots it midway, so start it with
  `-no-snapshot`.
- Debug APKs are signed per machine: run.sh uninstalls first, so a CI APK and a bob APK do not clash.
- bob's AVD is google_apis where CI's is AOSP; the speech status line differs, and the check
  accepts either.
- The gradle daemon holds about 1 GB; `./gradlew --stop` when done.
- Speech was never heard by a real voice, and spoken outcomes need headphones: neither is driven.
- `scripts/gateway-live.ts` drives the gateway against bob's live T3 with a demo thread; run
  `bun scripts/demo.ts cleanup` after it.
