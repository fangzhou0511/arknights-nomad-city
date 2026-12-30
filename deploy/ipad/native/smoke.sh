#!/bin/bash
# Run after the iPad web build. Use a dedicated simulator, never a daily app container.
set -euo pipefail
cd "$(dirname "$0")/../../.."
device="${IPAD_SIMULATOR:-iPad Air 11-inch (M4)}"
bundle=app.nomadcity.ipad.preview
data="$PWD/.data/ipad"
reports="$data/reports/IP03"
derived="$data/DerivedData"
mode="${1:---smoke}"
if [[ $mode == --upgrade ]]; then
  reports="$data/reports/IP12"
  bundle+=.upgrade
  derived="$data/UpgradeData"
fi
mkdir -p "$reports"
test -s "$data/www/index.html" || { echo '请先构建 iPad 网页'; exit 1; }

xcrun simctl bootstatus "$device" -b >/dev/null
# The two test apps share a fixed origin. Release it even if a check fails.
trap 'xcrun simctl terminate "$device" "$bundle" >/dev/null 2>&1 || true' EXIT
app="$derived/Build/Products/Debug-iphonesimulator/NomadPad.app"
marker="$(uuidgen)"
for pass in 1 2; do
  if [[ $pass == 1 || $mode == --upgrade ]]; then
    xcodebuild -project deploy/ipad/native/NomadPad.xcodeproj -scheme NomadPad \
      -configuration Debug -destination "platform=iOS Simulator,name=$device" \
      -derivedDataPath "$derived" PRODUCT_BUNDLE_IDENTIFIER="$bundle" CURRENT_PROJECT_VERSION="$pass" build 2>&1 \
      | sed -E "s|$HOME|~|g; s/[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}/<device>/g" >"$reports/build-$pass.log" \
      || { tail -n 24 "$reports/build-$pass.log"; exit 1; }
    xcrun simctl install "$device" "$app"
  fi
  cache="$(xcrun simctl get_app_container "$device" "$bundle" data)/Library/Caches/ip03.json"
  rm -f "$cache"
  xcrun simctl launch --terminate-running-process "$device" "$bundle" --ip03-smoke "$marker" "$mode"
  for ((i = 0; i < 60; i++)); do
    [[ -s "$cache" ]] && break
    sleep 1
  done
  xcrun simctl io "$device" screenshot "$reports/start-$pass.png" 2>/dev/null
  cp "$cache" "$reports/start-$pass.json"
  node --input-type=module - "$reports/start-$pass.json" "$pass" "$mode" <<'JS'
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const check = JSON.parse(readFileSync(process.argv[2], "utf8"));
assert.equal(check.origin, "http://127.0.0.1:39716");
for (const key of ["ui", "ready", "written"]) assert.equal(check[key], true, key);
assert.equal(check.restored, process.argv[3] === "2");
if (process.argv[4] === "--upgrade") {
  assert.equal(check.slots, 1);
  assert.equal(check.resumed, process.argv[3] === "2");
  assert.ok(check.hasTurn);
  assert.ok(check.draft, "workshop draft missing");
  if (process.argv[3] === "2") assert.ok(check.edited, "editor did not persist the change");
  console.log("PASS workshop", check.edited ? "editor saved rename" : "fixture created");
} else {
  assert.equal(check.range, true);
  assert.equal(check.decoded, 3);
  assert.equal(check.songs, 5);
  console.log("PASS WKWebView 5 track ranges and covers, click and two voice samples");
}
console.log("PASS", process.argv[3], check.origin, "requests", check.resources.length, "restored", check.restored);
JS
done
