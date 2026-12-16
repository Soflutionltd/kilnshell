#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -s)" == Darwin ]]
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
if [[ "${TEST_LEGACY_EXTRACT:-0}" == 1 ]]; then
  mkdir -p "$stage/bin" "$stage/dist/handlers"
  ditto bin/Kilnshell.app "$stage/bin/Kilnshell.app"
  cp dist/handlers/visual-mac.js "$stage/dist/handlers/"
  echo '{"type":"module"}' > "$stage/package.json"
  chmod 600 "$stage/bin/Kilnshell.app/Contents/MacOS/Kilnshell"
  (cd "$stage" && node --input-type=module -e "import {macVisual} from './dist/handlers/visual-mac.js'; const status=await macVisual({op:'visual_windows',allowed:['dev.soflution.kilnshell.fixture'],mode:'read'}); if(!status.access) process.exit(1);")
  test -x "$stage/bin/Kilnshell.app/Contents/MacOS/Kilnshell"
  codesign --verify --strict "$stage/bin/Kilnshell.app"
  echo "Legacy extraction passed"
fi
app="$stage/VisualFixture.app/Contents"
mkdir -p "$app/MacOS"
plutil -create xml1 "$app/Info.plist"
plutil -insert CFBundleIdentifier -string dev.soflution.kilnshell.fixture "$app/Info.plist"
plutil -insert CFBundleExecutable -string VisualFixture "$app/Info.plist"
xcrun swiftc -parse-as-library -warnings-as-errors native/visual/MacFixture.swift -o "$app/MacOS/VisualFixture"
codesign -s - --force "$stage/VisualFixture.app"
"$app/MacOS/VisualFixture" "$(command -v node)"
