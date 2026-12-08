#!/usr/bin/env bash
# Shoots docs/shots/pocket/: pocket at 412x915 against scripts/fake-t3.ts with a local ear and a
# fake mic, then the simulator beside pocket, then (with --live) one demo thread on the real
# server. Stops everything it starts.
#
#   scripts/pocket-proof.sh [--live]
set -euo pipefail
cd "$(dirname "$0")/.."
P="bun scripts/pocket.ts"
S="bun scripts/sim.ts"
D=docs/shots/pocket
T=$(mktemp -d)
trap '$P down; $S down; rm -rf "$T"' EXIT
mkdir -p "$D"

# The deck, a card menu, a live ticker, typed words, then speech, against the fake.
$P up --fake all --ear --wav ear/fixtures/run-tests-commit.wav >/dev/null
$P shot $D/01-now.png
$P input tap sleep=300
$P shot $D/02-card-menu.png
$P input double next next next next next next next next next next sleep=300 tap next tap sleep=600
# Working lists refactor billing first while it runs. The long-running thread is the next row,
# or the only one once billing is done, since the highlight stops at the last row.
$P input next tap sleep=2500
$P shot $D/03-thread-ticker.png
$P input "type=Also check the edge-7 rollout before you finish." sleep=300
$P shot $D/04-typed-confirm.png
$P input tap sleep=1200
$P shot $D/05-typed-sent.png
$P input hold=4500 &
sleep 3
$P shot $D/06-voice-listening.png
wait
sleep 4
$P shot $D/07-voice-heard.png
$P input tap sleep=1500
$P shot $D/08-voice-sent.png
$P eval 'document.getElementById("open-settings").click(), 1' >/dev/null
sleep 0.5
$P shot $D/09-settings.png
grep "message to" .pocket/fake.log | cut -c1-100
$P down

# The same three screens on the simulator and in pocket.
$S up --fake approval >/dev/null
$P up --fake approval >/dev/null
sleep 6
$S shot $T/sim-now.png >/dev/null; $P shot $T/pocket-now.png --hud >/dev/null
$S input click sleep=800; $P input tap sleep=300
$S shot $T/sim-menu.png >/dev/null; $P shot $T/pocket-menu.png --hud >/dev/null
$S input click sleep=1500; $P input tap sleep=1500
$S shot $T/sim-thread.png >/dev/null; $P shot $T/pocket-thread.png --hud >/dev/null
$S down; $P down
$P pair $D/parity.png "now=$T/sim-now.png,$T/pocket-now.png" "card menu=$T/sim-menu.png,$T/pocket-menu.png" "thread=$T/sim-thread.png,$T/pocket-thread.png"

[ "${1:-}" = --live ] || exit 0
# A demo question on the real server, answered from the text field. Fenced to the demo tag.
bun scripts/demo.ts launch question >/dev/null
$P up >/dev/null
sleep 15
$P shot $D/10-live-question.png
$P input tap sleep=400 tap sleep=1500 "type=Red, please." sleep=300
$P shot $D/11-live-typed-answer.png
$P input tap sleep=1000
sleep 25
$P shot $D/12-live-reply.png
$P down
bun scripts/demo.ts cleanup
