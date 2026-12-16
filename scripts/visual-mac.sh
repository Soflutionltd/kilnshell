#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -s)" == Darwin ]]
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
for arch in arm64 x86_64; do
  xcrun swiftc -parse-as-library -O -warnings-as-errors -target "$arch-apple-macos14.0" native/visual/Mac.swift native/visual/Consent.swift -o "$stage/$arch"
done
app="$stage/Kilnshell.app"
mkdir -p "$app/Contents/MacOS"
mkdir -p "$app/Contents/Resources/fr.lproj"
cp native/visual/fr.lproj/InfoPlist.strings "$app/Contents/Resources/fr.lproj/"
cp native/visual/Info.plist "$app/Contents/"
xcrun lipo -create "$stage/arm64" "$stage/x86_64" -output "$app/Contents/MacOS/Kilnshell"
codesign --force --options runtime --sign "${VISUAL_SIGN_IDENTITY:--}" "$app"
codesign --verify --strict "$app"
ditto "$app" bin/Kilnshell.app
codesign --verify --strict bin/Kilnshell.app
