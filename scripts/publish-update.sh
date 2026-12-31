#!/usr/bin/env bash
# Commits the update that is in the work tree, pushes it to main, and takes it back when CI fails on it.
# usage: scripts/publish-update.sh BASE-COMMIT
set -euo pipefail
base=$1
poll=${POLL_SECONDS:-30}

node scripts/dependency-update.mjs check
git fetch --quiet origin main
if [ "$(git rev-parse origin/main)" != "$base" ]; then
  echo "main moved since the tests started. The next run starts from the new main."
  exit 0
fi
# The next run plans the same update again, and CI would fail on it again.
reverted=$(git log -1 --format=%b --grep='^Revert "chore(deps): update the locked dependencies"' | grep -oE '[0-9a-f]{40}' | head -1 || true)
if [ -n "$reverted" ] && git diff --quiet "$reverted" -- package-lock.json scripts/browser/package-lock.json kernel/Cargo.lock; then
  echo "::error::CI failed on this update before, in $reverted. It is not pushed again."
  exit 1
fi
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
git commit --quiet --all --message "chore(deps): update the locked dependencies" --message "The workflow Dependency update made this commit after the light, heavy and browser tests passed."
commit=$(git rev-parse HEAD)
git push origin HEAD:refs/heads/main

# A push with the token of a workflow starts no other workflow.
gh workflow run ci.yml --ref main
gh workflow run pages.yml --ref main

conclusion=
for _ in $(seq "${POLL_TIMES:-120}"); do
  sleep "$poll"
  conclusion=$(gh run list --workflow ci.yml --commit "$commit" --event workflow_dispatch --limit 1 --json conclusion --jq '.[0].conclusion // ""') || conclusion=
  [ -z "$conclusion" ] || break
done
if [ "$conclusion" = success ]; then
  echo "CI passed on $commit"
  echo "published=true" >> "${GITHUB_OUTPUT:-/dev/null}"
  exit 0
fi
if [ -z "$conclusion" ]; then
  echo "::error::CI gave no result for $commit. The update stays on main."
  exit 1
fi

echo "::error::CI ended with $conclusion on $commit. A revert commit takes the update back."
git fetch --quiet origin main
git checkout --quiet --detach origin/main
git revert --no-edit "$commit"
git push origin HEAD:refs/heads/main
gh workflow run ci.yml --ref main
gh workflow run pages.yml --ref main
exit 1
