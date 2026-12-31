#!/usr/bin/env bash
# Commits the update that is in the work tree, and pushes it to main.
# usage: [RELEASE=VERSION] [REHEARSE=true] scripts/publish-update.sh BASE-COMMIT
set -euo pipefail
base=$1

node scripts/dependency-update.mjs check ${RELEASE:+release}
git fetch --quiet origin main
if [ "$(git rev-parse origin/main)" != "$base" ]; then
  echo "main moved since the tests started. The next run starts from the new main."
  exit 0
fi
# After a revert, the same package would fail again. A run that a person starts goes on.
last=$(git log -1 --format=%s --grep='chore(deps): update the locked dependencies')
if [[ "$last" == Revert* && "${GITHUB_EVENT_NAME:-schedule}" != workflow_dispatch ]]; then
  echo "::error::CI failed on the last update, and its revert is on main. Find the reason, and then start this workflow by hand with dry-run off."
  exit 1
fi
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
git commit --quiet --all --message "chore(deps): update the locked dependencies" --message "The workflow Dependency update made this commit after the light, heavy and browser tests passed."
[ -z "${RELEASE:-}" ] || node scripts/check-patch-release.mjs
[ "${REHEARSE:-}" != true ] || exit 0
git push origin HEAD:refs/heads/main
echo "commit=$(git rev-parse HEAD)" >> "${GITHUB_OUTPUT:-/dev/null}"
