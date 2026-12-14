#!/usr/bin/env bash
# Replaces the branch gh-pages of origin with one commit that has no parent and holds the site of the examples.
set -euo pipefail
cd "$(dirname "$0")/.."
site=$(mktemp -d)
trap 'rm -rf "$site" "$site.index"' EXIT

cp -R examples "$site/examples"
test -s "$site/examples/index.html"
# Without this file GitHub runs Jekyll on the branch.
touch "$site/.nojekyll"
echo '<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>spdx3tohtml examples</title><meta http-equiv="refresh" content="0; url=examples/"><a href="examples/">spdx3tohtml examples</a></html>' > "$site/index.html"

export GIT_INDEX_FILE="$site.index"
export GIT_AUTHOR_NAME='github-actions[bot]' GIT_AUTHOR_EMAIL='41898282+github-actions[bot]@users.noreply.github.com'
export GIT_COMMITTER_NAME=$GIT_AUTHOR_NAME GIT_COMMITTER_EMAIL=$GIT_AUTHOR_EMAIL
git --work-tree="$site" add --all --force .
commit=$(git commit-tree "$(git write-tree)" -m "Examples of $(git rev-parse HEAD)")
git push --force origin "$commit:refs/heads/gh-pages"
