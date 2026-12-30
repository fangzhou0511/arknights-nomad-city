#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
export NOMAD_TEST_CLIENT=mac
reports=.data/mac/reports
mkdir -p "$reports"
: > "$reports/steps.log"
step() {
  local name=$1
  shift
  if "$@" > "$reports/$name.log" 2>&1; then
    echo "PASS $name" | tee -a "$reports/steps.log"
  else
    echo "FAIL $name" | tee -a "$reports/steps.log"
    tail -n 16 "$reports/$name.log" >&2
    exit 1
  fi
}
step build pnpm build:mac
step types pnpm check:ipad
step adapted-types node deploy/ipad/build-web.mjs --mac --check-tree
step smoke bash deploy/mac/tests/smoke.sh
step offline node deploy/ipad/tests/offline.mjs
step desktop pnpm test:mac
if [[ "${1:-}" == --full ]]; then
  for suite in tutorial save music four-sidebar map-legibility action-room regional city-plans pad-journal build-summary covered-roles facility four-results export workshop library lan-preview host-preview; do
    step "$suite" node "deploy/ipad/tests/$suite.mjs"
  done
fi
echo "Reports in $reports"
