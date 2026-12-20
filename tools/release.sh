#!/usr/bin/env bash
# Runs every check locally, then pushes main (a push deploys). The Docker build only runs
# check:offline, so this script is the gate for the slow game checks.
#
#   tools/release.sh            check everything, then push
#   tools/release.sh --no-push  check only
set -euo pipefail
cd "$(dirname "$0")/.."

push=1
[[ "${1:-}" == "--no-push" ]] && push=0

if [[ $push == 1 ]]; then
    [[ "$(git branch --show-current)" == main ]] || { echo "not on main"; exit 1; }
    [[ -z "$(git status --porcelain)" ]] || { echo "uncommitted changes: commit first"; git status --short; exit 1; }
fi

start=$SECONDS
step() { echo; echo "== $1"; }

step "gradle test"
# copyEngine refreshes static/vendor/engine.js, which check:solo plays.
./gradlew test copyEngine -q

for s in $(node -p "Object.keys(require('./package.json').scripts).filter(k => k.startsWith('check:')).join(' ')"); do
    step "$s"
    npm run -s "$s"
done

echo; echo "All checks passed in $((SECONDS - start)) s."
if [[ $push == 1 ]]; then
    git push
    echo "Pushed; Dokploy deploys main."
fi
