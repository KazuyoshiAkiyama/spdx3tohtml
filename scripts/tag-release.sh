#!/usr/bin/env bash
# Tags HEAD, which is an update that passed CI on main, and starts the workflow Release on the tag.
# usage: scripts/tag-release.sh VERSION
set -euo pipefail
tag=v$1

node scripts/check-release.mjs "$tag"
node scripts/check-patch-release.mjs
# A second run of the job finds the tag of the first one.
if [ "$(git rev-parse --quiet --verify "refs/tags/$tag^{commit}")" != "$(git rev-parse HEAD)" ]; then git tag "$tag"; fi
git push origin "refs/tags/$tag"
# A tag that the token of a workflow pushes starts no workflow.
for _ in 1 2 3; do
  gh workflow run release.yml --ref "$tag" && exit
  sleep "${POLL_SECONDS:-30}"
done
echo "::error::$tag is on GitHub, and the workflow Release did not start."
exit 1
