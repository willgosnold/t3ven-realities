#!/usr/bin/env bash
# Playwright's newest Chromium without its sandbox, for Archify's browser check in docs/map/build.sh.
# bob's kernel settings refuse Chromium's sandbox, and a wrapper kept in /tmp does not survive a reboot.
#   scripts/lib/archify-chrome.sh --find   # print the Chromium it would run, or fail
chrome=$(ls -d "${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}"/chromium-*/chrome-linux64/chrome 2>/dev/null | sort -V | tail -1)
[ -n "$chrome" ] || { echo "no Playwright Chromium under ~/.cache/ms-playwright" >&2; exit 127; }
[ "${1:-}" = --find ] && { echo "$chrome"; exit 0; }
exec "$chrome" --no-sandbox "$@"
