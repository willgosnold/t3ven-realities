#!/usr/bin/env bash
# Drives T-3PO on a running emulator the way the operator will use it, against scripts/fake-t3.ts
# and the real gateway on this machine (10.0.2.2 from inside the emulator). Every step takes a
# screenshot into android/e2e/out/, and steps.txt says what passed. CI runs it in
# .github/workflows/android-emulator.yml; locally: an emulator up, the debug APK built, then
#
#   bash android/e2e/run.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
OUT=android/e2e/out
APK=android/app/build/outputs/apk/debug/app-debug.apk
PKG=dev.t3ven.t3po
rm -rf "$OUT" && mkdir -p "$OUT"
export GATEWAY_SECRET="e2e-$(date +%s%N)"
failures=0

log() { echo "[$(date +%T)] $*" | tee -a "$OUT/steps.txt"; }
check() {
  local what=$1
  shift
  if "$@"; then log "ok    $what"; else log "FAIL  $what"; failures=$((failures + 1)); fi
}
shot() { adb exec-out screencap -p >"$OUT/$1.png" && log "shot  $1.png"; }
within() {
  local seconds=$1
  shift
  for ((i = 0; i < seconds; i++)); do "$@" && return 0; sleep 1; done
  return 1
}
dump() {
  for _ in 1 2 3 4 5; do
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb pull /sdcard/ui.xml "$OUT/ui.xml" >/dev/null 2>&1 && return 0
    sleep 1
  done
  return 1
}
node() { dump && python3 android/e2e/ui.py "$OUT/ui.xml" "$1" "$2"; }
seen() { node "$1" "$2" >/dev/null; }
tap() {
  local xy
  for _ in 1 2 3 4 5 6 7 8; do
    xy=$(node "$1" "$2") && { adb shell input tap $xy; return 0; }
    sleep 1
  done
  return 1
}
expand() {
  local xy
  xy=$(node text "$1") || return 1
  set -- $xy
  adb shell input swipe "$1" "$2" "$1" $(($2 + 500)) 400
}
gateway_saw() { grep -q "\"event\":\"$1\"" "$OUT/gateway.log"; }
cards() { adb shell dumpsys notification --noredact | grep -c "pkg=$PKG .*tag=fake-"; }
card_posted() { adb shell dumpsys notification --noredact | grep -q "pkg=$PKG .*tag=$1 "; }
at_least_cards() { [ "$(cards)" -ge "$1" ]; }
top_is() { adb shell dumpsys activity activities | grep -E "topResumedActivity|ResumedActivity:" | head -1 | grep -q "$1"; }

# ---- The T3 side: the fake server and the gateway, as the service runs it.
bun scripts/fake-t3.ts all --port 4999 >"$OUT/fake.log" 2>&1 &
FAKE=$!
VITE_T3_ORIGIN=http://127.0.0.1:4999 VITE_T3_TOKEN=fake T3VEN_GATEWAY_ALL=1 GATEWAY_PORT=8792 \
  bun gateway/main.ts >"$OUT/gateway.log" 2>&1 &
GATEWAY=$!
trap 'kill $FAKE $GATEWAY 2>/dev/null' EXIT
check "gateway answers (401 without the secret)" within 30 sh -c '[ "$(curl -s -o /dev/null -w %{http_code} http://127.0.0.1:8792/v1/deck)" = 401 ]'
LINK=$(bun gateway/pair.ts http://10.0.2.2:8792 2>/dev/null | head -1)
log "pair link: ${LINK%%secret=*}secret=<redacted>"

# ---- Install, pair through the same link the operator scans, allow notifications.
check "APK installs" adb install -r "$APK"
adb shell pm grant $PKG android.permission.RECORD_AUDIO
adb shell am start -W -a android.intent.action.VIEW -d "'$LINK'" >/dev/null
check "the notification permission prompt shows" within 15 seen resource-id '.*permission_allow_button'
shot 01-permission-prompt
check "allow notifications" tap resource-id '.*permission_allow_button'
check "settings say the gateway is connected" within 20 seen text 'Connected\..*'
shot 02-paired

# ---- Card notifications.
check "card notifications posted" within 60 at_least_cards 5
log "cards posted: $(cards)"
check "a card arrives when a working thread finishes (refactor billing)" within 90 card_posted fake-streaming
adb shell cmd statusbar expand-notifications
sleep 2
shot 03-shade
check "expand the question card" expand '\? web: which migration first'
sleep 1
check "the question card offers Answer" within 5 seen text '(?i)answer'
shot 04-question-expanded
check "press Settle on the question card" tap text '(?i)settle'
check "the gateway settled it" within 10 gateway_saw thread.settle
check "the settled card leaves the phone" within 10 sh -c "! adb shell dumpsys notification --noredact | grep -q 'tag=fake-question '"
sleep 1
shot 05-settled

seen text '(?i)reply' || expand '\+ api: add retry to the webhook sender' || expand '\+ .*'
sleep 1
check "press Reply on a card" tap text '(?i)reply'
sleep 1
adb shell input text "also%sadd%sa%stest"
sleep 1
shot 06-reply-typed
check "send the inline reply" tap content-desc '(?i)send'
check "the gateway sent it to the thread" within 15 sh -c "grep -q '\"event\":\"thread.\(say\|answer\)\"' '$OUT/gateway.log'"
sleep 2
shot 07-reply-sent
adb shell cmd statusbar collapse

# ---- The talk sheet: the launcher shortcut, the assistant, the tile.
check "the launcher shortcut is published" sh -c "adb shell dumpsys shortcut | grep -q 'Talk to T-3PO'"
adb shell am start -W -a dev.t3ven.t3po.TALK -n $PKG/.TalkActivity >/dev/null
check "the sheet opens for T-3PO" within 10 seen text '-> T-3PO'
check "no recogniser on this image, and the sheet says so" within 10 seen text 'No speech recogniser.*'
shot 08-talk-no-recogniser
check "type on the sheet" tap resource-id "$PKG:id/words"
adb shell input text "what%sis%sa%srebase"
check "tap Send" tap resource-id "$PKG:id/send"
check "the gateway sent it to T-3PO" within 15 gateway_saw t3po.say
shot 09-talk-sent
sleep 2

check "T-3PO can hold the assistant role" adb shell cmd role add-role-holder android.app.role.ASSISTANT $PKG
log "assistant role holders: $(adb shell cmd role get-role-holders android.app.role.ASSISTANT | tr -d '\r')"
adb shell settings put global power_button_long_press 5
adb shell input keyevent --longpress KEYCODE_POWER
if within 8 top_is TalkActivity; then
  log "ok    long-press power opens the talk sheet"
else
  log "note  long-press power did not open the sheet here; trying the assist key"
  adb shell input keyevent KEYCODE_BACK
  adb shell input keyevent KEYCODE_ASSIST
  check "the assist key opens the talk sheet" within 8 top_is TalkActivity
fi
shot 10-assistant
adb shell input keyevent KEYCODE_BACK
sleep 1

adb shell cmd statusbar add-tile $PKG/.TalkTile >/dev/null 2>&1
adb shell cmd statusbar click-tile $PKG/.TalkTile >/dev/null 2>&1
check "the Quick Settings tile opens the talk sheet" within 8 top_is TalkActivity
shot 11-tile
adb shell input keyevent KEYCODE_BACK
sleep 1

# ---- Share a link from another app.
adb shell am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT "'https://ci.example/run/42 flaky test'" >/dev/null
if ! within 5 top_is ShareActivity; then
  log "note  a chooser came first; picking T-3PO in it"
  tap text 'T-3PO'
fi
check "the share sheet lists T-3PO and the waiting threads" within 15 seen text 'Send to:'
shot 12-share-targets
check "share to T-3PO" tap text 'T-3PO'
check "the talk sheet holds the shared text" within 10 seen text '.*ci.example/run/42.*'
shot 13-share-confirm
check "tap Send" tap resource-id "$PKG:id/send"
check "the gateway sent the share to T-3PO" within 15 sh -c "[ \$(grep -c '\"event\":\"t3po.say\"' '$OUT/gateway.log') -ge 2 ]"
sleep 2

# ---- After a reboot: the boot receiver starts the stream again.
adb shell am force-stop $PKG
if adb root >/dev/null 2>&1 && sleep 3 && adb wait-for-device; then
  adb shell am broadcast -a android.intent.action.BOOT_COMPLETED -f 0x20 -n $PKG/.BootReceiver >/dev/null
  check "the boot receiver brings the cards back" within 30 at_least_cards 3
else
  log "note  adb root unavailable; boot receiver not exercised"
fi

# ---- The main screen's pocket page.
adb shell am start -W -n $PKG/.MainActivity >/dev/null
tap text '(?i)pocket'
sleep 3
shot 14-pocket-webview

adb logcat -d -b crash >"$OUT/crash.txt"
adb logcat -d -s t3po:* AndroidRuntime:E >"$OUT/logcat.txt"
check "no crash in the app" sh -c "! grep -q $PKG '$OUT/crash.txt'"
log "done, $failures failed"
[ "$failures" -eq 0 ]
