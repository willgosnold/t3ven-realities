#!/usr/bin/env bash
# Writes .env.local with the local T3 origin and a bearer token. A worktree reuses the main
# checkout's file, so there is one token per machine, not one per worktree.
set -euo pipefail
cd "$(dirname "$0")/.."
main="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
if [ "$main" != "$PWD" ] && [ -f "$main/.env.local" ]; then
  cp -p "$main/.env.local" .env.local
  echo "copied .env.local from $main"
  exit 0
fi
rt="${T3_RUNTIME_FILE:-$HOME/.t3/userdata/server-runtime.json}"
origin=$(bun -e 'console.log(JSON.parse(await Bun.file(process.argv[1]).text()).origin)' "$rt")
token=$(t3 auth session issue --scope orchestration:read --scope orchestration:operate --ttl 30d --label t3ven-realities --token-only)
umask 077
printf 'VITE_T3_ORIGIN=%s\nVITE_T3_TOKEN=%s\n' "$origin" "$token" > .env.local
echo "wrote .env.local (origin $origin)"
