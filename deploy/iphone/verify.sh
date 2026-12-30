#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
device="${IPHONE_SIMULATOR:-iPhone 17 Pro}"
data="$PWD/.data/iphone"
bundle=app.nomadcity.iphone.preview
test -s "$data/www/local/layout.css" || { echo '请先运行 pnpm build:iphone'; exit 1; }
# Resolve a single iPhone and use its UDID for every operation, even with multiple iPads running.
id=$(xcrun simctl list devices available -j | node -e '
const devices=Object.values(JSON.parse(require("fs").readFileSync(0)).devices).flat()
  .filter(d=>d.deviceTypeIdentifier.includes(".iPhone-") && [d.name,d.udid].includes(process.argv[1]));
if(devices.length!==1) throw Error("请通过 IPHONE_SIMULATOR 指定唯一的 iPhone UDID");
console.log(devices[0].udid)' "$device")
xcrun simctl bootstatus "$id" -b >/dev/null
xcodebuild -project deploy/iphone/native/NomadPhone.xcodeproj -scheme NomadPhone \
  -configuration Debug -destination "platform=iOS Simulator,id=$id" \
  -derivedDataPath "$data/DerivedData" -parallel-testing-enabled NO test
marker=$(uuidgen)
for pass in 1 2; do
  cache="$(xcrun simctl get_app_container "$id" "$bundle" data)/Library/Caches/ip03.json"
  rm -f "$cache"
  xcrun simctl launch --terminate-running-process "$id" "$bundle" --ip03-smoke "$marker"
  for ((i=0; i<60; i++)); do
    [[ -s "$cache" ]] && break
    sleep 1
  done
  node --input-type=module - "$cache" "$pass" <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const result = JSON.parse(readFileSync(process.argv[2], "utf8"));
assert.equal(result.origin, "http://127.0.0.1:39717");
for (const key of ["ui", "ready", "written", "range"]) assert.equal(result[key], true, key);
assert.equal(result.restored, process.argv[3] === "2");
assert.equal(result.decoded, 3);
assert.equal(result.songs, 5);
console.log("PASS iPhone", process.argv[3], result.origin, "restored", result.restored);
JS
done
xcrun simctl io "$id" screenshot "$data/home.png"
