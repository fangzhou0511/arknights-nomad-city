#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
bash deploy/mac/build.sh --smoke
app=.data/mac/DerivedData/Build/Products/Debug/NomadMac.app
mkdir -p .data/mac/reports
for phase in create resume; do
  png=".data/mac/reports/native-$phase.png"
  "$app/Contents/MacOS/NomadMac" "--$phase" >"$png"
  file "$png" | grep -q 'PNG image data'
done
