#!/usr/bin/env bash
# After a merge, on bob in the main checkout: pull, install, restart only the services whose code or
# unit changed and wait until each is active, answers and holds T3, then rebuild and publish the APK when
# android/ changed and the maps when docs/map/src did. One line per step, saying what it did or why
# it skipped. Exits non-zero when a unit is not active at the end, a service that talks to T3 has
# no T3, or a step failed.
#
#   scripts/deploy.sh             # do it
#   scripts/deploy.sh --dry-run   # fetch, then print the plan for the upstream branch; change nothing
#
# What each target runs is stamped by scripts/lib/deploy.ts and kept in ~/.local/state/t3ven/deploy
# once it is live, so a run that stopped halfway redoes only what it did not finish.
set -euo pipefail
cd "$(dirname "$0")/.."
dry=0
case "${1:-}" in
  --dry-run) dry=1 ;;
  "") ;;
  *) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
state="${T3VEN_DEPLOY_STATE:-${XDG_STATE_HOME:-$HOME/.local/state}/t3ven/deploy}"
served="${T3VEN_SERVED:-${XDG_DATA_HOME:-$HOME/.local/share}/t3ven/apk}"
wait_s="${T3VEN_DEPLOY_WAIT:-180}"
t3_wait_s="${T3VEN_DEPLOY_T3_WAIT:-30}"
[ $dry = 1 ] || mkdir -p "$state/logs"
rc=0
say() { printf '%-14s %s\n' "$1" "$2"; }
short() { git rev-parse --short "$1"; }
was() { cat "$state/$1" 2>/dev/null || true; }
why_changed() { # a target's stamp against the one recorded when it last went live
  local old
  old=$(was "$1")
  if [ -z "$old" ]; then echo "no record of what it runs"; elif [ "$old" != "$2" ]; then echo "changed"; fi
}

# Whether a unit answers on its port, as `scripts/services.sh status` asks it.
answers() {
  case $1 in
    t3ven-ear) curl -fsS -m 3 -o /dev/null "http://127.0.0.1:${EAR_PORT:-8765}/" ;;
    t3ven-notify) curl -fsS -m 3 -o /dev/null "http://127.0.0.1:${NOTIFY_PORT:-8791}/even/widget" ;;
    t3ven-pocket) curl -fsS -m 3 -o /dev/null "http://127.0.0.1:${POCKET_PORT:-8792}/t3ven/pocket.html" ;;
    t3ven-gateway) [ "$(curl -sS -m 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:8793/v1/deck 2>/dev/null)" != 000 ] ;;
    t3ven-digest) curl -fsS -m 3 -o /dev/null http://127.0.0.1:8794/v1/status ;;
    *) true ;;
  esac
}
live() { systemctl --user is-active --quiet "$1.service" && answers "$1" 2>/dev/null; }

# Where a service that talks to T3 says whether it holds it, as `scripts/services.sh status` asks.
status_url() {
  case $1 in
    t3ven-notify) echo "http://127.0.0.1:${NOTIFY_PORT:-8791}/v1/status" ;;
    t3ven-gateway) echo "http://127.0.0.1:8793/v1/status" ;;
    t3ven-digest) echo "http://127.0.0.1:8794/v1/status" ;;
  esac
}
# One line on the unit's hold on T3 (scripts/lib/health.ts), and success only when it holds it.
holds_t3() { curl -fsS -m 3 "$(status_url "$1")" 2>/dev/null | bun scripts/lib/health.ts; }

# 1. Pull.
before=$(git rev-parse HEAD)
if [ $dry = 1 ]; then
  git fetch -q
  ref=$(git rev-parse -q --verify '@{u}' || git rev-parse HEAD)
  say pull "would move $(short "$before") to $(short "$ref"), $(git rev-list --count "HEAD..$ref") commits"
else
  git pull --ff-only -q
  ref=$(git rev-parse HEAD)
  if [ "$before" = "$ref" ]; then say pull "already at $(short "$ref")"; else say pull "$(short "$before") to $(short "$ref"), $(git rev-list --count "$before..$ref") commits"; fi
fi

# 2. Install.
if [ $dry = 1 ]; then
  say install "would run bun install --ignore-scripts"
elif bun install --ignore-scripts >"$state/logs/install.log" 2>&1; then
  say install "bun install: $(tail -1 "$state/logs/install.log")"
else
  say install "FAILED: $state/logs/install.log"
  exit 1
fi

# 3. The plan: one stamp per unit, the APK and the maps, for the commit being deployed.
plan=$(bun scripts/lib/deploy.ts "$ref")
stamp() { awk -v t="$1" '$1 == t { print $2 }' <<<"$plan"; }
mapfile -t units < <(awk '/^t3ven-/ { print $1 }' <<<"$plan")
restart=()
declare -A reason=()
for u in "${units[@]}"; do
  why=$(why_changed "$u" "$(stamp "$u")" | sed 's/^changed$/its code or unit changed/')
  if [ -n "$why" ]; then
    restart+=("$u")
    reason[$u]=$why
    [ $dry = 1 ] && say "$u" "would restart: $why"
  elif [ $dry = 1 ]; then
    say "$u" "would leave running: unchanged$(systemctl --user is-active --quiet "$u.service" || echo ', but not running, so would start it')"
  fi
done

# 4. Services: write the units, restart the changed ones, start any not running, then wait for each.
if [ $dry = 0 ]; then
  installed=1
  if T3VEN_RESTART="${restart[*]}" scripts/services.sh install >"$state/logs/services.log" 2>&1; then
    say services "installed; restarted ${restart[*]:-none}"
  else
    say services "FAILED: $state/logs/services.log"
    installed=0
    rc=1
  fi
  no_t3=()
  for u in "${units[@]}"; do
    # Unrecorded, so the next run restarts it again.
    if [ $installed = 0 ] && [ -n "${reason[$u]:-}" ]; then say "$u" "not restarted: services.sh failed; ${reason[$u]}"; continue; fi
    end=$((SECONDS + wait_s))
    until live "$u" || [ $SECONDS -ge $end ]; do sleep 1; done
    if live "$u"; then
      stamp "$u" >"$state/$u"
      if [ -n "${reason[$u]:-}" ]; then did="restarted, ${reason[$u]}"; else did="left running: unchanged"; fi
      if [ -z "$(status_url "$u")" ]; then say "$u" "$did; active and answers"; continue; fi
      # Up is not enough: a service that cannot reach T3 answers and does nothing.
      end=$((SECONDS + t3_wait_s))
      until held=$(holds_t3 "$u") || [ $SECONDS -ge $end ]; do sleep 1; done
      if held=$(holds_t3 "$u"); then
        say "$u" "$did; active, answers and holds T3"
      else
        say "$u" "$did; active and answers, but HAS NO T3 after ${t3_wait_s} s: $held"
        no_t3+=("$u")
        rc=1
      fi
    else
      say "$u" "NOT active and answering after ${wait_s} s: journalctl --user -u $u"
      rc=1
    fi
  done
fi

# 5. The APK, when android/ changed since the one being served.
why=$(why_changed apk "$(stamp apk)" | sed 's|^changed$|android/ changed|; s|what it runs|what the served one was built from|')
[ -z "$why" ] && [ ! -s "$served/t3po.apk" ] && why="none is served"
if [ -z "$why" ]; then
  say apk "skipped: android/ unchanged since the served APK"
elif [ $dry = 1 ]; then
  say apk "would rebuild and publish to $served/t3po.apk: $why"
elif (cd android && ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}" ./gradlew -q assembleDebug) >"$state/logs/apk.log" 2>&1; then
  mkdir -p "$served"
  cp android/app/build/outputs/apk/debug/app-debug.apk "$served/t3po.apk.tmp" && mv "$served/t3po.apk.tmp" "$served/t3po.apk"
  stamp apk >"$state/apk"
  say apk "rebuilt and published to $served/t3po.apk: $why"
else
  say apk "FAILED to build: $state/logs/apk.log"
  rc=1
fi
# The Gradle daemon holds about 1 GB.
[ $dry = 1 ] || [ -z "$why" ] || (cd android && ./gradlew -q --stop >/dev/null 2>&1) || true

# 6. The maps, when docs/map/src changed since the ones being served.
why=$(why_changed maps "$(stamp maps)" | sed 's|^changed$|docs/map/src changed|; s|what it runs|what the served ones were built from|')
[ -z "$why" ] && [ ! -s "$served/map/maps.html" ] && why="none are served"
if [ -z "$why" ]; then
  say maps "skipped: docs/map/src unchanged since the served maps"
elif [ $dry = 1 ]; then
  say maps "would rebuild and copy to $served/map/: $why"
elif docs/map/build.sh >"$state/logs/maps.log" 2>&1; then
  mkdir -p "$served/map"
  cp docs/map/*.html "$served/map/"
  stamp maps >"$state/maps"
  say maps "rebuilt and copied to $served/map/: $why"
else
  say maps "FAILED to build: $state/logs/maps.log (Archify needs ARCHIFY_CHROME on bob, docs/map/README.md)"
  rc=1
fi

# 7. Every unit active at the end, or the run failed.
if [ $dry = 0 ]; then
  down=()
  for u in "${units[@]}"; do systemctl --user is-active --quiet "$u.service" || down+=("$u"); done
  if [ ${#down[@]} -eq 0 ]; then say done "all ${#units[@]} units active"; else say done "not active: ${down[*]}"; rc=1; fi
  [ ${#no_t3[@]} -eq 0 ] || say done "UP WITH NO T3: ${no_t3[*]}. scripts/services.sh status says why"
fi
exit $rc
