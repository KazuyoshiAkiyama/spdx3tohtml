#!/usr/bin/env bash
# Read-only check: is this checkout worth driving? Prints one line per fact
# and exits non-zero on the first thing that would make a proof meaningless.
set -u
cd "$(dirname "$0")/../../.." || exit 1
fail=0
say() { printf '%s\n' "$*"; }
bad() { say "FAIL $*"; fail=1; }

want=$(node -p "require('./package.json').version" 2>/dev/null)
if [ ! -f dist/cli.js ]; then
  bad "dist/cli.js is missing: run npm run build"
else
  got=$(node dist/cli.js --version 2>/dev/null)
  if [ "$got" = "$want" ]; then say "ok   dist/cli.js reports $got"; else bad "dist/cli.js reports '$got', package.json says '$want'"; fi
  newer=$(find src schema scripts/build.mjs -type f -newer dist/cli.js 2>/dev/null | head -3)
  if [ -n "$newer" ]; then bad "dist is older than: $(echo "$newer" | tr '\n' ' ')- run npm run build"; else say "ok   dist is not older than src"; fi
fi

pw=""
for candidate in "${PLAYWRIGHT_PATH:-}" "$HOME/workspace/tools/browser-test/node_modules/playwright" /tmp/bt/node_modules/playwright; do
  if [ -n "$candidate" ] && [ -d "$candidate" ]; then pw=$candidate; break; fi
done
if [ -n "$pw" ]; then say "ok   playwright at $pw"; else bad "playwright not found: set PLAYWRIGHT_PATH (the browser recipes cannot run; npm test still can)"; fi

for fixture in fixtures/rich-sample.spdx.json fixtures/agl-base-files.spdx.json; do
  if [ -f "$fixture" ]; then say "ok   $fixture"; else bad "$fixture is missing"; fi
done
say "head $(git rev-parse --short HEAD 2>/dev/null) (map last synced at $(sed -n 's/^last-synced-commit: //p' .claude/skills/verify/SKILL.md))"
exit $fail
