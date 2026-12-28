#!/usr/bin/env bash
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

pw=scripts/browser/node_modules/playwright
if ! node -e "require('./$pw')" 2>/dev/null; then
  bad "playwright is not installed: run npm ci --prefix scripts/browser (the browser recipes cannot run; npm test still can)"
elif ! node -e "require('./$pw').chromium.launch().then((browser) => browser.close()).catch((error) => { console.error(error.message); process.exit(1); })"; then
  bad "Chromium does not start: run npx --prefix scripts/browser playwright install --only-shell chromium"
else
  say "ok   playwright at $pw starts Chromium"
fi

for fixture in fixtures/yocto-like-sample.spdx.json fixtures/agl-base-files.spdx.json; do
  if [ -f "$fixture" ]; then say "ok   $fixture"; else bad "$fixture is missing"; fi
done
say "head $(git rev-parse --short HEAD 2>/dev/null) (map last synced at $(sed -n 's/^last-synced-commit: //p' .claude/skills/verify/SKILL.md))"
exit $fail
