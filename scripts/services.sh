#!/usr/bin/env bash
# The ear, the notifier, pocket, the gateway and the digest as systemd user services on the T3
# machine, and the lexicon's nightly rebuild as a timer. See docs/GO-LIVE.md.
#
#   scripts/services.sh install   # write the units, give the notifier and the digest read-only tokens once, start them all
#   scripts/services.sh status    # each unit's state, and whether each answers
#   scripts/services.sh logs      # follow the logs (journalctl)
#   scripts/services.sh remove    # stop and delete the units; the token file stays
#
# Run it from the checkout the services should run from. Installing again is safe.
set -euo pipefail
cd "$(dirname "$0")/.."
units="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
env_file="${XDG_CONFIG_HOME:-$HOME/.config}/t3ven/notify.env"
names=(t3ven-ear t3ven-notify t3ven-pocket t3ven-gateway t3ven-digest)
gateway_env="${XDG_CONFIG_HOME:-$HOME/.config}/t3ven/gateway.env"
digest_env="${XDG_CONFIG_HOME:-$HOME/.config}/t3ven/digest.env"

probe() {
  local secret
  secret=$(cat "${EAR_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/t3ven-ear}/secret" 2>/dev/null || true)
  printf 'ear       %s\n' "$(curl -fsS -m 3 http://127.0.0.1:${EAR_PORT:-8765}/ 2>&1 | head -1)"
  [ -n "$secret" ] && printf 'ear secret in %s\n' "${EAR_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/t3ven-ear}/secret"
  printf 'notifier  %s\n' "$(curl -fsS -m 3 http://127.0.0.1:${NOTIFY_PORT:-8791}/even/widget 2>&1)"
  printf 'pocket    %s\n' "$(curl -fsS -m 3 -o /dev/null -w 'HTTP %{http_code}' http://127.0.0.1:${POCKET_PORT:-8792}/t3ven/pocket.html 2>&1)"
  printf 'gateway   %s\n' "$(curl -sS -m 3 -o /dev/null -w '%{http_code} (401 without the secret is up)' http://127.0.0.1:8793/v1/deck 2>&1)"
  printf 'digest    %s\n' "$(curl -fsS -m 3 http://127.0.0.1:8794/v1/status 2>&1)"
}

case "${1:-}" in
  install)
    bun=$(command -v bun)
    t3=$(command -v t3)
    if [ ! -s "$env_file" ]; then
      rt="${T3_RUNTIME_FILE:-$HOME/.t3/userdata/server-runtime.json}"
      origin=$(bun -e 'console.log(JSON.parse(await Bun.file(process.argv[1]).text()).origin)' "$rt")
      token=$(t3 auth session issue --scope orchestration:read --ttl "${T3VEN_NOTIFY_TTL:-365d}" --label t3ven-notify --token-only)
      mkdir -p "$(dirname "$env_file")"
      (umask 077 && printf 'VITE_T3_ORIGIN=%s\nVITE_T3_TOKEN=%s\n' "$origin" "$token" > "$env_file")
      echo "wrote $env_file: a read-only T3 session for the notifier (t3 auth session list shows t3ven-notify)"
    fi
    if [ ! -s "$gateway_env" ]; then
      token=$(t3 auth session issue --scope orchestration:read --scope orchestration:operate --ttl "${T3VEN_GATEWAY_TTL:-365d}" --label t3ven-gateway --token-only)
      (umask 077 && printf 'VITE_T3_ORIGIN=%s\nVITE_T3_TOKEN=%s\n' "$(sed -n 's/^VITE_T3_ORIGIN=//p' "$env_file")" "$token" > "$gateway_env")
      echo "wrote $gateway_env: the gateway's T3 session (t3ven-gateway); pair the phone with: bun gateway/pair.ts <public url>"
    fi
    if [ ! -s "$digest_env" ]; then
      # Read only: a process that pipes thread text into a model must not be able to act on a thread.
      token=$(t3 auth session issue --scope orchestration:read --ttl "${T3VEN_DIGEST_TTL:-365d}" --label t3ven-digest --token-only)
      (umask 077 && printf 'VITE_T3_ORIGIN=%s\nVITE_T3_TOKEN=%s\n' "$(sed -n 's/^VITE_T3_ORIGIN=//p' "$env_file")" "$token" > "$digest_env")
      echo "wrote $digest_env: a read-only T3 session for the digest service (t3ven-digest)"
    fi
    mkdir -p "$units"
    for n in "${names[@]}"; do
      sed -e "s|@REPO@|$PWD|g" -e "s|@BUN@|$bun|g" -e "s|@T3@|$t3|g" "deploy/systemd/$n.service" > "$units/$n.service"
    done
    sed -e "s|@REPO@|$PWD|g" -e "s|@BUN@|$bun|g" deploy/systemd/t3ven-lexicon.service > "$units/t3ven-lexicon.service"
    cp deploy/systemd/t3ven-lexicon.timer "$units/t3ven-lexicon.timer"
    systemctl --user daemon-reload
    systemctl --user enable "${names[@]/%/.service}"
    systemctl --user restart "${names[@]/%/.service}"
    systemctl --user enable --now t3ven-lexicon.timer
    echo "the lexicon rebuilds each night; build it now with: systemctl --user start t3ven-lexicon"
    [ "$(loginctl show-user "$USER" -p Linger --value)" = yes ] ||
      echo "To keep them running after logout and start them at boot, run: sudo loginctl enable-linger $USER"
    echo "started ${names[*]}. The ear loads its models and pocket builds for a few seconds; then: scripts/services.sh status"
    ;;
  status)
    systemctl --user --no-pager --lines=0 status "${names[@]/%/.service}" t3ven-lexicon.timer | grep -E '^●|Active:|Trigger:' || true
    probe
    ;;
  logs)
    exec journalctl --user -f -u t3ven-ear -u t3ven-notify -u t3ven-pocket -u t3ven-gateway -u t3ven-digest
    ;;
  remove)
    systemctl --user disable --now "${names[@]/%/.service}" t3ven-lexicon.timer 2>/dev/null || true
    for n in "${names[@]}"; do rm -f "$units/$n.service"; done
    rm -f "$units/t3ven-lexicon.service" "$units/t3ven-lexicon.timer"
    systemctl --user daemon-reload
    echo "removed ${names[*]}. $env_file and $digest_env stay; delete them and revoke t3ven-notify and t3ven-digest (t3 auth session list) to undo the tokens."
    ;;
  *)
    sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
