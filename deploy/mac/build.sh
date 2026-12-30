#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
data="$PWD/.data/mac"
configuration=Release
if [[ "${1:-}" == --smoke ]]; then
  configuration=Debug
  set -- PRODUCT_BUNDLE_IDENTIFIER=app.nomadcity.mac.preview.smoke
fi
xcodebuild -quiet -project deploy/mac/native/NomadMac.xcodeproj -scheme NomadMac \
  -configuration "$configuration" -destination "platform=macOS,arch=$(uname -m)" \
  -derivedDataPath "$data/DerivedData" "$@" build
app="$data/DerivedData/Build/Products/$configuration/NomadMac.app"
codesign --verify --deep --strict "$app"
diff -qr "$data/www" "$app/Contents/Resources/www"
echo "$app"
