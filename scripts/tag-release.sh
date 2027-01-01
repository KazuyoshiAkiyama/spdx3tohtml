#!/usr/bin/env bash
# Tags HEAD, which is an update that passed CI on main, starts the workflow Release on the tag, and waits for it.
# GitHub tells nobody when a run fails that a workflow started, so this script has to fail with it.
# usage: scripts/tag-release.sh VERSION
set -euo pipefail
tag=v$1
poll=${POLL_SECONDS:-30}

node scripts/check-release.mjs "$tag"
node scripts/check-patch-release.mjs
# A second run of the job finds the tag of the first one.
if [ "$(git rev-parse --quiet --verify "refs/tags/$tag^{commit}")" != "$(git rev-parse HEAD)" ]; then git tag "$tag"; fi
git push origin "refs/tags/$tag"
# A tag that the token of a workflow pushes starts no workflow.
started=
since=$(date -u +%Y-%m-%dT%H:%M:%SZ)
for _ in 1 2 3; do
  if gh workflow run release.yml --ref "$tag"; then started=true; break; fi
  sleep "$poll"
done
if [ -z "$started" ]; then
  echo "::error::$tag is on GitHub, and the workflow Release did not start."
  exit 1
fi
conclusion=
for _ in $(seq "${POLL_TIMES:-150}"); do
  sleep "$poll"
  conclusion=$(gh run list --workflow release.yml --branch "$tag" --created ">=$since" --limit 1 --json conclusion --jq '.[0].conclusion // ""') || conclusion=
  [ -z "$conclusion" ] || break
done
[ "$conclusion" = success ] && exit
echo "::error::The workflow Release did not pass on $tag (${conclusion:-no result}). See on npm whether $tag is there."
exit 1
