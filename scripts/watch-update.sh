#!/usr/bin/env bash
# Runs CI on an update that is on main, and takes the update back when CI does not pass.
# usage: scripts/watch-update.sh COMMIT
set -euo pipefail
commit=$1
poll=${POLL_SECONDS:-30}

# A push with the token of a workflow starts no other workflow.
start() {
  for _ in 1 2 3; do
    gh workflow run "$1" --ref main && return
    sleep "$poll"
  done
  echo "::warning::$1 did not start"
  return 1
}

conclusion=
start pages.yml || true
if start ci.yml; then
  # CI starts on the head of main, and a person can have pushed in the meantime.
  git fetch --quiet origin main
  tested=$(git rev-parse origin/main)
  for _ in $(seq "${POLL_TIMES:-120}"); do
    sleep "$poll"
    conclusion=$(gh run list --workflow ci.yml --commit "$tested" --limit 1 --json conclusion --jq '.[0].conclusion // ""') || conclusion=
    [ -z "$conclusion" ] || break
  done
fi
if [ "$conclusion" = success ]; then
  echo "CI passed on $tested"
  echo "passed=true" >> "${GITHUB_OUTPUT:-/dev/null}"
  exit 0
fi

echo "::error::CI did not pass on $commit (${conclusion:-no result})."
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
for _ in 1 2 3; do
  git fetch --quiet origin main
  git checkout --quiet --detach origin/main
  if ! git revert --no-edit "$commit"; then
    echo "::error::A later commit changed the same lines, so the update stays on main."
    exit 1
  fi
  if git push origin HEAD:refs/heads/main; then
    echo "reverted=true" >> "${GITHUB_OUTPUT:-/dev/null}"
    start pages.yml || true
    start ci.yml || true
    exit 1
  fi
done
echo "::error::The revert could not be pushed, so the update stays on main."
exit 1
