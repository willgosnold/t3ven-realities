#!/usr/bin/env bash
# The ear, the notifier, pocket, the gateway and the digest as systemd user services on the T3
# machine, the lexicon's nightly rebuild and the hourly correction probe as timers. See docs/GO-LIVE.md.
#
#   scripts/services.sh install   # write the units, give the notifier and the digest their T3 tokens once, start them all
#   scripts/services.sh status    # each unit's state, whether each answers, and whether each holds T3
#   scripts/services.sh logs      # follow the logs (journalctl)
#   scripts/services.sh remove    # stop and delete the units, then print each session, token file and secret left, with the command that ends it
#
# Run it from the checkout the services should run from. Installing again is safe.
set -euo pipefail
cd "$(dirname "$0")/.."
units="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
env_file="${XDG_CONFIG_HOME:-$HOME/.config}/t3ven/notify.env"
names=(t3ven-ear t3ven-notify t3ven-pocket t3ven-gateway t3ven-digest)
timers=(t3ven-lexicon t3ven-correction-probe)
gateway_env="${XDG_CONFIG_HOME:-$HOME/.config}/t3ven/gateway.env"
digest_env="${XDG_CONFIG_HOME:-$HOME/.config}/t3ven/digest.env"
# Where T3 says it listens. The units name it, and each service reads it before every connect
# (tailnet/origin.ts), so no env file holds T3's address.
runtime="${T3_RUNTIME_FILE:-$HOME/.t3/userdata/server-runtime.json}"

# Whether a service answers at its status route, and whether it holds T3 (scripts/lib/health.ts).
held() {
  local out code
  out=$(curl -sS -m 3 -w '\n%{http_code}' "$1" 2>&1) || { echo "does not answer: ${out%%$'\n'*}"; return; }
  code=${out##*$'\n'}
  [ "$code" = 200 ] || { echo "answers $code at /v1/status, so it has no status: is it an older build?"; return; }
  printf '%s' "${out%$'\n'*}" | bun scripts/lib/health.ts || true
}

probe() {
  local secret
  secret=$(cat "${EAR_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/t3ven-ear}/secret" 2>/dev/null || true)
  printf 'ear       %s\n' "$(curl -fsS -m 3 http://127.0.0.1:${EAR_PORT:-8765}/ 2>&1 | head -1)"
  [ -n "$secret" ] && printf 'ear secret in %s\n' "${EAR_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/t3ven-ear}/secret"
  printf 'notifier  %s\n' "$(held http://127.0.0.1:${NOTIFY_PORT:-8791}/v1/status)"
  printf 'pocket    %s\n' "$(curl -fsS -m 3 -o /dev/null -w 'HTTP %{http_code}' http://127.0.0.1:${POCKET_PORT:-8792}/t3ven/pocket.html 2>&1)"
  printf 'gateway   %s\n' "$(held http://127.0.0.1:8793/v1/status)"
  printf 'digest    %s\n' "$(held http://127.0.0.1:8794/v1/status)"
  printf 'digest    counts %s\n' "$(curl -fsS -m 3 http://127.0.0.1:8794/v1/status 2>&1)"
}

case "${1:-}" in
  install)
    bun=$(command -v bun)
    t3=$(command -v t3)
    if [ ! -s "$env_file" ]; then
      token=$(t3 auth session issue --scope orchestration:read --ttl "${T3VEN_NOTIFY_TTL:-365d}" --label t3ven-notify --token-only)
      mkdir -p "$(dirname "$env_file")"
      (umask 077 && printf 'VITE_T3_TOKEN=%s\n' "$token" > "$env_file")
      echo "wrote $env_file: a read-only T3 session for the notifier (t3 auth session list shows t3ven-notify)"
    fi
    if [ ! -s "$gateway_env" ]; then
      token=$(t3 auth session issue --scope orchestration:read --scope orchestration:operate --ttl "${T3VEN_GATEWAY_TTL:-365d}" --label t3ven-gateway --token-only)
      (umask 077 && printf 'VITE_T3_TOKEN=%s\n' "$token" > "$gateway_env")
      echo "wrote $gateway_env: the gateway's T3 session (t3ven-gateway); pair the phone with: bun gateway/pair.ts <public url>"
    fi
    if [ ! -s "$digest_env" ]; then
      # Read only: a process that pipes thread text into a model must not be able to act on a thread.
      token=$(t3 auth session issue --scope orchestration:read --ttl "${T3VEN_DIGEST_TTL:-365d}" --label t3ven-digest --token-only)
      (umask 077 && printf 'VITE_T3_TOKEN=%s\n' "$token" > "$digest_env")
      echo "wrote $digest_env: a read-only T3 session for the digest service (t3ven-digest)"
    fi
    # The notifier and the digest watch every machine this T3 links to: each gets a second session
    # here that may list the links and ask a machine for a one-time credential, which it redeems
    # there for a read-only session (tailnet/fleet.ts, docs/MACHINES.md). The gateway acts on
    # threads there, so its session also holds orchestration:operate, which the credential carries.
    # Added once, to an env file written before machines.
    for f in "$env_file" "$digest_env" "$gateway_env"; do
      if ! grep -q '^T3VEN_HUB_TOKEN=' "$f"; then
        label="t3ven-$(basename "$f" .env)-machines"
        operate=(); [ "$f" = "$gateway_env" ] && operate=(--scope orchestration:operate)
        token=$(t3 auth session issue --scope orchestration:read "${operate[@]}" --scope access:read --scope access:write --ttl "${T3VEN_HUB_TTL:-365d}" --label "$label" --token-only)
        (umask 077 && printf 'T3VEN_HUB_TOKEN=%s\n' "$token" >> "$f")
        echo "added to $f: a session that lists this T3's links and asks them for sessions there ($label)"
      fi
    done
    # An env file written before the services followed T3 holds a copy of its address, which goes
    # stale when T3 moves. The units name T3's runtime file instead, so the copy goes.
    for f in "$env_file" "$digest_env" "$gateway_env"; do
      if grep -q '^VITE_T3_ORIGIN=' "$f"; then
        sed -i '/^VITE_T3_ORIGIN=/d' "$f"
        echo "removed T3's address from $f: the service reads it from $runtime before every connect"
      fi
    done
    if origin=$(bun -e 'console.log(JSON.parse(await Bun.file(process.argv[1]).text()).origin)' "$runtime" 2>/dev/null); then
      echo "T3 listens on $origin now, says $runtime"
    else
      echo "warning: $runtime names no T3 address yet; the services wait for it and say so in scripts/services.sh status"
    fi
    mkdir -p "$units"
    for n in "${names[@]}"; do
      sed -e "s|@REPO@|$PWD|g" -e "s|@BUN@|$bun|g" -e "s|@T3@|$t3|g" -e "s|@RUNTIME@|$runtime|g" "deploy/systemd/$n.service" > "$units/$n.service"
    done
    for n in "${timers[@]}"; do
      sed -e "s|@REPO@|$PWD|g" -e "s|@BUN@|$bun|g" -e "s|@RUNTIME@|$runtime|g" "deploy/systemd/$n.service" > "$units/$n.service"
      cp "deploy/systemd/$n.timer" "$units/$n.timer"
    done
    systemctl --user daemon-reload
    systemctl --user enable "${names[@]/%/.service}"
    # T3VEN_RESTART names the units to restart (scripts/deploy.sh sets it, maybe empty); unset, all of them.
    # Every unit is started either way, which leaves one already running alone.
    restart=(${T3VEN_RESTART-${names[*]}})
    [ ${#restart[@]} -eq 0 ] || systemctl --user restart "${restart[@]/%/.service}"
    systemctl --user start "${names[@]/%/.service}"
    systemctl --user enable --now "${timers[@]/%/.timer}"
    echo "the lexicon rebuilds each night; build it now with: systemctl --user start t3ven-lexicon"
    echo "the correction probe times the ear's correction each hour; read it with: bun scripts/correction-report.ts"
    [ "$(loginctl show-user "$USER" -p Linger --value)" = yes ] ||
      echo "To keep them running after logout and start them at boot, run: sudo loginctl enable-linger $USER"
    echo "restarted ${restart[*]:-none}, started any not running. The ear loads its models and pocket builds for a few seconds; then: scripts/services.sh status"
    ;;
  status)
    systemctl --user --no-pager --lines=0 status "${names[@]/%/.service}" "${timers[@]/%/.timer}" | grep -E '^●|Active:|Trigger:' || true
    probe
    ;;
  logs)
    exec journalctl --user -f -u t3ven-ear -u t3ven-notify -u t3ven-pocket -u t3ven-gateway -u t3ven-digest
    ;;
  remove)
    systemctl --user disable --now "${names[@]/%/.service}" "${timers[@]/%/.timer}" 2>/dev/null || true
    for n in "${names[@]}"; do rm -f "$units/$n.service"; done
    for n in "${timers[@]}"; do rm -f "$units/$n.service" "$units/$n.timer"; done
    systemctl --user daemon-reload
    echo "removed ${names[*]} and the timers ${timers[*]}. Left behind, with the commands that finish the job:"
    # The T3 sessions: the three services' own, and the ones pocket issued to the operator's devices.
    if command -v t3 >/dev/null; then
      t3 auth session list --json | bun -e '
        const all = JSON.parse(await Bun.stdin.text());
        const ours = all.filter((s) => /^t3ven-(notify|gateway|digest|pocket|glasses)(-|$)/.test(s.client?.label ?? ""));
        for (const s of ours) console.log(`  t3 auth session revoke ${s.sessionId}    # ${s.client.label}`);
        if (!ours.length) console.log("  no t3ven sessions on T3");'
    else
      echo "  t3 auth session list, then t3 auth session revoke <id> for t3ven-notify, t3ven-gateway, t3ven-digest and each t3ven-pocket-* or t3ven-glasses-*"
    fi
    # The files that hold those sessions' tokens, the services' sessions on the other machines, and the ear's and the gateway's secrets.
    machines_dir="${XDG_CONFIG_HOME:-$HOME/.config}/t3ven"
    for f in "$env_file" "$gateway_env" "$digest_env" "$machines_dir/notify-machines.json" "$machines_dir/digest-machines.json" "${GATEWAY_SECRET_FILE:-${XDG_CONFIG_HOME:-$HOME/.config}/t3ven/gateway-secret}" "${EAR_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/t3ven-ear}/secret"; do
      [ -e "$f" ] && echo "  rm $f"
    done
    echo "  on each linked machine, t3 auth session list shows the services' read-only sessions there (t3ven-notify, t3ven-digest, via this machine); revoke them there"
    echo "  tailscale serve status lists the paths that now lead nowhere; tailscale serve --https=443 --set-path <path> off removes one"
    echo "Kept on purpose: the ear's models in ${EAR_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/t3ven-ear}, its recordings and lexicon in ${EAR_DATA:-${XDG_DATA_HOME:-$HOME/.local/share}/t3ven-ear}, and the settings beside the env files."
    ;;
  *)
    sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
