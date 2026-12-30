#!/bin/bash
# From a checkout with the locked pnpm dependencies. Never signs or publishes.
set -euo pipefail
cd "$(dirname "$0")/../.."
mode="${1:---simulator}"
case "$mode" in
  --web|--simulator|--unsigned|--full) ;;
  *) echo 'Usage: bash deploy/ipad/verify.sh [--web|--simulator|--unsigned|--full]' >&2; exit 2 ;;
esac
export BROWSER_CHANNEL="${BROWSER_CHANNEL:-chrome}"
reports=.data/ipad/reports/IP15
mkdir -p "$reports"
: >"$reports/steps.log"
step() {
  local label=$1
  shift
  echo "Running $label"
  if "$@" 2>&1 | sed -E "s|$HOME|~|g; s/[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}/<id>/g" >"$reports/$label.log"; then
    echo "PASS $label" | tee -a "$reports/steps.log"
  else
    echo "FAIL $label" | tee -a "$reports/steps.log"
    tail -n 15 "$reports/$label.log" >&2
    exit 1
  fi
}

step assets pnpm assets:ipad:full
step voices pnpm voices:check
step types pnpm check:ipad
step web node deploy/ipad/build-web.mjs
step audit node deploy/ipad/tests/audit.mjs
step offline pnpm test:ipad
if [[ $mode == --full ]]; then
  step adapted-types node deploy/ipad/build-web.mjs --check-tree
  for suite in music lobby save layout four-sidebar map-legibility turn-cue city-plans action-room regional pad-journal build-summary covered-roles facility four-dialogs four-results library modes investment martin bond mizuki tutorial tutorial-explore tutorial-review export window workshop lan-preview host-preview performance; do
    step "$suite" node "deploy/ipad/tests/$suite.mjs"
  done
  step wire-compile xcrun swiftc deploy/ipad/native/HostProtocol.swift deploy/ipad/tests/wire/main.swift -o "$reports/wire-test"
  step wire "$reports/wire-test"
  step android pnpm build:android:full
  step android-host node deploy/android/full/tests/host.mjs
  step migration node deploy/ipad/tests/migration.mjs
  step campaign node deploy/android/full/tests/campaign.mjs .data/ipad/reports/IP07/campaign --ipad
  step creator node deploy/android/full/tests/V70工坊.mjs .data/ipad/reports/IP10 deploy/android/full/tests/V69-draft.json .data/ipad/www 1024 --ipad
  step lan node deploy/ipad/tests/lan.mjs
  step guest node deploy/ipad/tests/guest.mjs
  step host node deploy/ipad/tests/host.mjs
  step upgrade bash deploy/ipad/native/smoke.sh --upgrade
  step exports xcodebuild -project deploy/ipad/native/NomadPad.xcodeproj -scheme NomadPad -configuration Debug \
    -destination "platform=iOS Simulator,name=${IPAD_SIMULATOR:-iPad Air 11-inch (M4)}" \
    -derivedDataPath "$PWD/.data/ipad/DerivedData" -parallel-testing-enabled NO test
fi
if [[ $mode == --unsigned || $mode == --full ]]; then
  step device xcodebuild -project deploy/ipad/native/NomadPad.xcodeproj -scheme NomadPad -configuration Release \
    -destination 'generic/platform=iOS' -derivedDataPath "$PWD/.data/ipad/DeviceData" CODE_SIGNING_ALLOWED=NO build
  step device-audit node deploy/ipad/tests/audit.mjs .data/ipad/DeviceData/Build/Products/Release-iphoneos/NomadPad.app
  cp "$reports/manifest.json" "$reports/manifest-device.json"
fi
if [[ $mode == --simulator || $mode == --full ]]; then
  step simulator bash deploy/ipad/native/smoke.sh
  step simulator-audit node deploy/ipad/tests/audit.mjs .data/ipad/DerivedData/Build/Products/Debug-iphonesimulator/NomadPad.app
  cp "$reports/manifest.json" "$reports/manifest-simulator.json"
fi
echo "Reports: $reports"
