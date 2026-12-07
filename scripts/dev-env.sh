#!/usr/bin/env bash
# Writes .env.local: the local T3 origin, a bearer token, and a throwaway demo project.
# A worktree copies the main checkout's file, so there is one token per machine.
set -euo pipefail
cd "$(dirname "$0")/.."
main="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
if [ "$main" != "$PWD" ]; then
  [ -f "$main/.env.local" ] && grep -q '^T3VEN_DEMO_PROJECT=' "$main/.env.local" || "$main/scripts/dev-env.sh" >/dev/null
  cp -p "$main/.env.local" .env.local
  echo "copied .env.local from $main"
  exit 0
fi
rt="${T3_RUNTIME_FILE:-$HOME/.t3/userdata/server-runtime.json}"
origin=$(bun -e 'console.log(JSON.parse(await Bun.file(process.argv[1]).text()).origin)' "$rt")
token=$(sed -n 's/^VITE_T3_TOKEN=//p' .env.local 2>/dev/null || true)
[ -n "$token" ] || token=$(t3 auth session issue --scope orchestration:read --scope orchestration:operate --ttl 30d --label t3ven-realities --token-only)
demo="$HOME/.t3ven-demo"
mkdir -p "$demo"
project_id() {
  curl -fsS -H "authorization: Bearer $token" "$origin/api/projects" |
    bun -e 'const {projects} = await Bun.stdin.json(); console.log(projects.find((p) => p.workspaceRoot === process.argv[1])?.id ?? "")' "$demo"
}
project=$(project_id)
if [ -z "$project" ]; then
  t3 project add --title "t3ven demo" "$demo" >/dev/null
  project=$(project_id)
fi
[ -n "$project" ] || { echo "could not register the demo project at $demo" >&2; exit 1; }
umask 077
printf 'VITE_T3_ORIGIN=%s\nVITE_T3_TOKEN=%s\nT3VEN_DEMO_PROJECT=%s\n' "$origin" "$token" "$project" > .env.local
echo "wrote .env.local (origin $origin, demo project $project)"
