#!/bin/bash
# Uses a separate simulator bundle, build cache and XCTest runner. Never targets a paired iPad.
set -euo pipefail
cd "$(dirname "$0")/../../.."
device='iPad Pro 13-inch (M5)'
data="$PWD/.data/ipad"
derived="$data/ProData"
reports="$data/reports/Pro"
test -s "$data/www/index.html" || { echo '请先构建 iPad 网页'; exit 1; }
mkdir -p "$reports" "$derived"
run="$(mktemp -d "$reports/$(date +%Y%m%d-%H%M%S)-XXXXXX")"
temp="$(mktemp -d "$derived/attachments-XXXXXX")"
echo "模拟器截图与日志  ${run#"$PWD"/}"

# Check the simulator name exactly. A later SDK may offer several runtime versions.
read -r udid < <(xcrun simctl list devices available --json | node -e '
  const {devices} = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  const options = Object.entries(devices).filter(([sdk])=>sdk.includes(".iOS-"))
    .sort(([a],[b])=>b.localeCompare(a,"en",{numeric:true}))
    .flatMap(([,entries])=>entries).filter(d=>d.name===process.argv[1] && d.isAvailable);
  const match = options.find(d=>d.state==="Booted") ?? options[0];
  if (!match) throw Error("请安装 "+process.argv[1]+" 模拟器");
  console.log(match.udid);
' "$device")

cleanup() {
  xcrun simctl terminate "$udid" app.nomadcity.ipad.preview.pro.NomadPad >/dev/null 2>&1 || true
}
trap cleanup EXIT
xcrun simctl bootstatus "$udid" -b >/dev/null &
boot=$!
result="$temp/Pro.xcresult"
exit_code=0
xcodebuild -project deploy/ipad/native/NomadPad.xcodeproj -scheme NomadPad \
  -configuration Debug -destination "platform=iOS Simulator,id=$udid" \
  -derivedDataPath "$derived" -resultBundlePath "$result" \
  'PRODUCT_BUNDLE_IDENTIFIER=app.nomadcity.ipad.preview.pro.$(TARGET_NAME:rfc1034identifier)' \
  'SWIFT_ACTIVE_COMPILATION_CONDITIONS=$(inherited) PRO_SIMULATOR_TEST' \
  -only-testing:NomadPadUITests/NomadPadUITests/testProLandscapePractice \
  -parallel-testing-enabled NO test 2>&1 \
  | sed -lE "s|$HOME|~|g; s/[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}/<device>/g" \
  >"$run/test.log" || exit_code=$?
wait "$boot"
if [[ $exit_code == 0 && ! -d "$result" ]]; then
  echo '找不到本次 XCUITest 结果，无法验证截图。' >&2
  exit 1
fi
if [[ -d "$result" ]]; then
  xcrun xcresulttool export attachments --path "$result" --output-path "$temp/export" >/dev/null
  node --input-type=module - "$temp/export" "$run" "$exit_code" <<'JS'
import {copyFileSync, readFileSync} from "node:fs";
import {join} from "node:path";
const [source, out, code] = process.argv.slice(2);
const manifest = JSON.parse(readFileSync(join(source, "manifest.json"), "utf8"));
const missing = new Set(["home", "board", "music", "hand", "selected", "completed", "exit"]);
for (const {attachments} of manifest) {
  for (const file of attachments) {
    const label = /pro-(home|board|music|hand|selected|completed|exit|failure)/.exec(file.suggestedHumanReadableName)?.[1];
    if (!label) continue;
    const path = join(source,file.exportedFileName);
    const data = readFileSync(path);
    if (data.toString("ascii", 1, 4) !== "PNG") throw Error("截图格式不正确 "+label);
    const width = data.readUInt32BE(16), height = data.readUInt32BE(20);
    copyFileSync(path,join(out,label+".png"));
    console.log(label, width, "×", height);
    if (width > height) missing.delete(label);
  }
}
if (code === "0" && missing.size) throw Error("缺少横屏截图 "+[...missing].join(", "));
JS
fi
if [[ $exit_code != 0 ]]; then
  grep -E 'error:|failed|TEST FAILED' "$run/test.log" | tail -15 || true
  exit "$exit_code"
fi
grep -F 'Pro practice ' "$run/test.log" || true
grep -E 'Executed 1 test|TEST SUCCEEDED' "$run/test.log" | tail -2
