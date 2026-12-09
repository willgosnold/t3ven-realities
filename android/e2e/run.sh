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
# High ports, so a run on bob never meets the services there (pocket 8792, gateway 8793).
FAKE_PORT=${E2E_FAKE_PORT:-14999}
GATEWAY_PORT=${E2E_GATEWAY_PORT:-18793}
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
seen() { node "$1" "$2" >/dev/null; }
tap() {
  local xy
  for _ in 1 2 3 4 5 6 7 8; do
    xy=$(node "$1" "$2") && { adb shell input tap $xy; return 0; }
    sleep 1
  done
  return 1
}
node() { dump && python3 android/e2e/ui.py "$OUT/ui.xml" "$@"; }
# Expands the card titled like $1: the group's chevron first when Android grouped the cards,
# then the card's own. Done when the chevron nearest the title says Collapse.
expand() {
  local title expand collapse
  for _ in 1 2 3; do
    title=$(node text "$1") || return 1
    collapse=$(python3 android/e2e/ui.py "$OUT/ui.xml" text "$1" content-desc 'Collapse' 2>/dev/null) &&
      [ $(( ${collapse#* } - ${title#* } )) -lt 120 ] && [ $(( ${title#* } - ${collapse#* } )) -lt 120 ] && return 0
    expand=$(python3 android/e2e/ui.py "$OUT/ui.xml" text "$1" content-desc 'Expand') || return 1
    adb shell input tap $expand
    sleep 1
  done
  return 1
}
gateway_saw() { grep -q "\"event\":\"$1\"" "$OUT/gateway.log"; }
cards() { adb shell dumpsys notification --noredact | grep -c "pkg=$PKG .*tag=fake-"; }
card_posted() { adb shell dumpsys notification --noredact | grep -q "pkg=$PKG .*tag=$1 "; }
at_least_cards() { [ "$(cards)" -ge "$1" ]; }
top_is() { adb shell dumpsys activity activities | grep -E "topResumedActivity|ResumedActivity:" | head -1 | grep -q "$1"; }
# Android's resolver: a list the first time, then "<verb> with T-3PO" and Just once.
pick_t3po() {
  if seen text '.* (with|using) T-3PO'; then tap text '(?i)just once'; else tap text 'T-3PO' && { tap text '(?i)just once' 3 || true; }; fi
}

# ---- The T3 side: the fake server and the gateway, as the service runs it.
bun scripts/fake-t3.ts all --port $FAKE_PORT >"$OUT/fake.log" 2>&1 &
FAKE=$!
VITE_T3_ORIGIN=http://127.0.0.1:$FAKE_PORT VITE_T3_TOKEN=fake T3VEN_GATEWAY_ALL=1 GATEWAY_PORT=$GATEWAY_PORT \
  bun gateway/main.ts >"$OUT/gateway.log" 2>&1 &
GATEWAY=$!
trap 'kill $FAKE $GATEWAY 2>/dev/null' EXIT
check "gateway answers (401 without the secret)" within 30 sh -c "[ \"\$(curl -s -o /dev/null -w %{http_code} http://127.0.0.1:$GATEWAY_PORT/v1/deck)\" = 401 ]"
LINK=$(bun gateway/pair.ts http://10.0.2.2:$GATEWAY_PORT 2>/dev/null | head -1)
log "pair link: ${LINK%%secret=*}secret=<redacted>"

# ---- Install, pair through the same link the operator scans, allow notifications.
adb uninstall $PKG >/dev/null 2>&1
check "APK installs" adb install "$APK"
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
check "expand the question card, which names its machine" expand '\? web: which migration first on fake T3'
sleep 1
check "the question card offers Answer" within 5 seen text '(?i)answer'
shot 04-question-expanded
check "press Settle on the question card" tap text '(?i)settle'
check "the gateway settled it" within 10 gateway_saw thread.settle
check "the settled card leaves the phone" within 10 sh -c "! adb shell dumpsys notification --noredact | grep -q 'tag=fake-question '"
sleep 1
shot 05-settled

check "expand a finished card with a suggestion" expand '\+ api: add rate limit on fake T3'
shot 05b-suggestion-expanded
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
# An AOSP image has no recogniser; a Google APIs one has one but no model, and no audio here.
# Either way the sheet must say so in words and leave typing open.
check "the sheet listens or says plainly why it cannot" within 15 seen text '(Listening\.\.\.|No speech recogniser.*|This phone has no speech model.*|Nothing heard.*|The recogniser needs the network.*|The microphone gave no audio.*)'
sleep 6
dump >/dev/null
log "sheet status: $(python3 - "$OUT/ui.xml" <<'PY'
import sys, xml.etree.ElementTree as ET
for n in ET.parse(sys.argv[1]).iter("node"):
    if n.get("resource-id") == "dev.t3ven.t3po:id/status": print(n.get("text"))
PY
)"
shot 08-talk-sheet
check "type on the sheet" tap resource-id "$PKG:id/words"
adb shell input text "what%sis%sa%srebase"
check "tap Send" tap resource-id "$PKG:id/send"
check "the gateway sent it to T-3PO" within 15 gateway_saw t3po.say
shot 09-talk-sent
sleep 2

check "T-3PO can hold the assistant role" adb shell cmd role add-role-holder android.app.role.ASSISTANT $PKG
log "assistant role holders: $(adb shell cmd role get-role-holders android.app.role.ASSISTANT | tr -d '\r')"
adb shell am start -W -a android.intent.action.ASSIST >/dev/null
# The Google app answers ASSIST too, as it will on the Pixel, so Android asks which.
within 4 top_is TalkActivity || { log "note  ASSIST offers a chooser (T-3PO and Google)"; shot 10-assist-chooser; pick_t3po; }
check "the ASSIST intent opens the talk sheet" within 8 top_is TalkActivity
shot 10-assist-intent
adb shell input keyevent KEYCODE_BACK
sleep 1
adb shell settings put global power_button_long_press 5
log "assistant setting: $(adb shell settings get secure assistant | tr -d '\r')"
adb shell input keyevent KEYCODE_HOME
sleep 2
check "long-press power opens the talk sheet" sh -c "adb shell input keyevent --longpress KEYCODE_POWER && sleep 3 && adb shell dumpsys activity activities | grep -m1 topResumedActivity | grep -q TalkActivity"
shot 10-long-press-power
adb shell input keyevent KEYCODE_BACK
sleep 1

adb shell cmd statusbar add-tile $PKG/.TalkTile >/dev/null 2>&1
# A tile just added may not be bound yet, and a click before then is dropped (seen once in CI).
click_tile() { adb shell cmd statusbar click-tile $PKG/.TalkTile >/dev/null 2>&1; sleep 3; top_is TalkActivity; }
check "the Quick Settings tile opens the talk sheet" within 4 click_tile
shot 11-tile
adb shell input keyevent KEYCODE_BACK
sleep 1

# ---- Share a link from another app.
adb shell am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT "'https://ci.example/run/42 flaky test'" >/dev/null
if ! within 5 top_is ShareActivity; then
  log "note  a chooser came first; picking T-3PO in it"
  pick_t3po
fi
check "the share sheet lists T-3PO and the waiting threads" within 15 seen text 'Send to:'
check "T-3PO is listed once" sh -c "[ \$(grep -o 'text=\"T-3PO\"' '$OUT/ui.xml' | wc -l) -eq 1 ]"
shot 12-share-targets
check "share to T-3PO" tap text 'T-3PO'
check "the talk sheet holds the shared text" within 10 seen text '.*ci.example/run/42.*'
shot 13-share-confirm
check "tap Send" tap resource-id "$PKG:id/send"
check "the gateway sent the share to T-3PO" within 15 sh -c "[ \$(grep -c '\"event\":\"t3po.say\"' '$OUT/gateway.log') -ge 2 ]"
sleep 2

# ---- After a real reboot: the boot receiver starts the stream again.
adb reboot
adb wait-for-device
within 180 sh -c '[ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d "\r")" = 1 ]'
check "after a reboot the stream comes back and posts the cards" within 90 at_least_cards 3
adb shell cmd statusbar expand-notifications
sleep 2
shot 14-after-reboot
adb shell cmd statusbar collapse

# ---- The main screen's pocket page.
adb shell am start -W -n $PKG/.MainActivity >/dev/null
tap text '(?i)pocket'
sleep 3
shot 15-pocket-webview

adb logcat -d -b crash >"$OUT/crash.txt"
adb logcat -d -s t3po:* AndroidRuntime:E >"$OUT/logcat.txt"
check "no crash in the app" sh -c "! grep -q $PKG '$OUT/crash.txt'"
log "done, $failures failed"
[ "$failures" -eq 0 ]
