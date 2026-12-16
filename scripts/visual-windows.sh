#!/bin/bash
# Cross-compile the x64 .NET Framework helper in an isolated container on the build VPS.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -sm)" == "Linux x86_64" ]]
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
curl -fsSL --retry 2 -o "$stage/ref.zip" https://api.nuget.org/v3-flatcontainer/microsoft.netframework.referenceassemblies.net48/1.0.3/microsoft.netframework.referenceassemblies.net48.1.0.3.nupkg
echo "8a7e348538e7eb91351696911689f49e3d4f63f8bab517432bbe159b8b1104a2  $stage/ref.zip" | sha256sum -c -
unzip -q "$stage/ref.zip" 'build/.NETFramework/v4.8/*.dll' -d "$stage"
docker run --rm --network none -u "$(id -u):$(id -g)" -v "$stage:/build" -v "$PWD/native/visual:/src:ro" -w /build \
  mono@sha256:34d816779b1248b5cfd095770b64ecbaf1798e2aca693a91c11a018dce9c7ad5 \
  csc -nologo -warnaserror+ -platform:x64 -optimize+ -deterministic -target:exe -out:visual-windows.exe \
  -nostdlib -lib:/build/build/.NETFramework/v4.8 -r:mscorlib.dll,System.dll,System.Core.dll,System.Drawing.dll,WindowsBase.dll,UIAutomationClient.dll,UIAutomationTypes.dll,System.Web.Extensions.dll /src/Windows.cs
install -m 644 "$stage/visual-windows.exe" bin/visual-windows.exe
