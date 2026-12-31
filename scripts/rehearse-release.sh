#!/usr/bin/env bash
# Commits the update that is in the work tree without a push, and then changes the commit so that the gate must stop it.
# usage: RELEASE=VERSION scripts/rehearse-release.sh BASE-COMMIT
set -euo pipefail
: "${RELEASE:?The plan made no release}"

REHEARSE=true scripts/publish-update.sh "$1"
node scripts/check-release.mjs "v$RELEASE"
good=$(git rev-parse HEAD)

must_stop() {
  git commit --quiet --all --amend --no-edit
  if node scripts/check-patch-release.mjs; then
    echo "::error::The gate let $1 pass"
    exit 1
  fi
  echo "The gate stopped $1"
  git reset --quiet --hard "$good"
}

echo '// one more line' >> src/cli/run.ts
must_stop 'a changed source file'
sed -i 's/npm audit/true/' .github/workflows/release.yml
must_stop 'a changed workflow'
IFS=. read -r major minor _ <<< "$RELEASE"
sed -i "s/${RELEASE//./\\.}/$major.$((minor + 1)).0/" package.json package-lock.json src/model/version.ts CHANGELOG.md
must_stop 'a minor version'
