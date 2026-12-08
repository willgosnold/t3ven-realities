#!/usr/bin/env bash
# Rebuilds every map in docs/map from docs/map/src with Archify, from the repo root.
#   ARCHIFY=~/.claude/skills/archify docs/map/build.sh            all of them
#   ARCHIFY=~/.claude/skills/archify docs/map/build.sh bob voice  only these
# ARCHIFY_CHROME may point at a Chromium; on bob that is a wrapper adding --no-sandbox.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
archify="${ARCHIFY:-$HOME/.claude/skills/archify}/bin/archify.mjs"
export ARCHIFY_UPDATE_CHECK_DISABLED=1
# Archify's browser check needs a Chromium. Unless one is named, use Playwright's through our wrapper.
if [ -z "${ARCHIFY_CHROME:-}" ] && scripts/lib/archify-chrome.sh --find >/dev/null 2>&1; then export ARCHIFY_CHROME="$PWD/scripts/lib/archify-chrome.sh"; fi
evidence=$(mktemp -d)
trap 'rm -rf "$evidence"; rm -f docs/map/*.delivery.json docs/map/*.finalize*.json' EXIT

diagrams=(system:architecture voice:sequence kernel:architecture screens:lifecycle bob:architecture models:architecture unproven:architecture maps:architecture)
pages=(diagnosis-review phone)
want=("$@")
# One map: Archify's JSON verdict is printed only when it fails, and the build stops there.
finalize() {
	local name=$1 out
	shift
	if out=$(node "$archify" finalize "$@" --json); then echo "ok   $name"; else
		echo "FAIL $name"
		echo "$out"
		exit 1
	fi
}
wanted() { [ ${#want[@]} -eq 0 ] || [[ " ${want[*]} " == *" $1 "* ]]; }

wanted unproven && python3 docs/map/src/unproven.py
for d in "${diagrams[@]}"; do
	name=${d%%:*} type=${d##*:}
	wanted "$name" || continue
	repo=(--repo-root .)
	[ "$name" = maps ] && repo=()
	finalize "$name" "$type" "docs/map/src/$name.$type.json" "docs/map/$name.html" "${repo[@]}" --quality showcase --out-dir "$evidence/$name"
done
for p in "${pages[@]}"; do
	wanted "$p" || continue
	finalize "$p" explainer "docs/map/src/$p.archify.md" "docs/map/$p.html" --repo-root .
done
if wanted diagnosis; then
	node "$archify" code-analysis prepare . --out "$evidence/analysis" --language ts --locale en >/dev/null
	cp "$evidence/analysis/analysis/repo.analysis.html" docs/map/diagnosis.html && echo "ok   diagnosis"
fi
# Tailscale Serve's file server redirects any .../index.html to the parent folder, so the hub is
# maps.html and every back link points there; index.html is a copy for the folder URL.
cp docs/map/maps.html docs/map/index.html
