#!/bin/bash
# BN Stream for Mac - build script (macOS with Xcode and XcodeGen; runs in .github/workflows/mac-app.yml).
#   ./build.sh prepare   copy web/ into build/web, make the icon set, write BNStream.xcodeproj
#   ./build.sh app       universal (arm64 + x86_64) app, ad-hoc signed -> build/BN-Stream-macOS-<version>.zip
#   ./build.sh version
# Version: mac-app/VERSION (one number for the whole project). The web files are copied, never edited here.
set -euo pipefail
cd "$(dirname "$0")"
HERE="$(pwd)"
WEB="$HERE/../web"
TN_VERSION="${TN_VERSION:-$(tr -d ' \r\n' < "$HERE/VERSION")}"
export TN_VERSION
export TN_BUILD="${TN_BUILD:-${GITHUB_RUN_NUMBER:-1}}"
ZIP="$HERE/build/BN-Stream-macOS-$TN_VERSION.zip"

# 11.4.0: VLCKit 3.x for macOS - the same file CocoaPods installs (pod VLCKit 3.7.3), from download.videolan.org,
# checked against the sha256 of the podspec; kept in build/vendor between builds (and in the workflow cache)
VLCKIT_URL="https://download.videolan.org/pub/cocoapods/prod/VLCKit-3.7.3-319ed2c0-79128878.tar.xz"
VLCKIT_SHA="019afdae4e2e2d0f3ac325fac8f7ba0af25dca70b9d157df7d60db88e0be8e5d"
vlckit() {
  [ -f build/vendor/VLCKit.xcframework/Info.plist ] && return 0
  mkdir -p build/vendor
  local tarball="build/vendor/vlckit.tar.xz"
  curl -fsSL --retry 3 -o "$tarball" "$VLCKIT_URL"
  echo "$VLCKIT_SHA  $tarball" | shasum -a 256 -c - || { echo "VLCKit checksum mismatch" >&2; rm -f "$tarball"; exit 1; }
  rm -rf build/vendor/x && mkdir -p build/vendor/x
  tar -xJf "$tarball" -C build/vendor/x
  local fw; fw="$(find build/vendor/x -maxdepth 4 -type d -name VLCKit.xcframework | head -1)"
  [ -n "$fw" ] || { echo "no VLCKit.xcframework in the archive" >&2; exit 1; }
  rm -rf build/vendor/VLCKit.xcframework
  mv "$fw" build/vendor/
  rm -rf build/vendor/x "$tarball"
  echo "VLCKit 3.7.3 ready"
}

prepare() {
  rm -rf build/web build/Assets.xcassets build/Info.plist BNStream.xcodeproj
  mkdir -p build/web
  # 11.14.1: the decoders' wasm64 builds (*-64.wasm) are never loaded (compat.js asks for -simd, -atomic or plain)
  rsync -a --exclude '_t' --exclude 'tests' --exclude '*.md' --exclude '.DS_Store' --exclude 'vendor/libmedia-*/**/*-64.wasm' "$WEB/" build/web/
  [ -f build/web/index.html ] && [ -f build/web/app.js ] && [ -f build/web/sw.js ] || { echo "web copy is incomplete" >&2; exit 1; }
  # 11.5: the phone remote page (web/remote/) is served by the app itself from build/web/remote (RemoteHost.swift)
  [ -f build/web/remote/index.html ] || echo "note: web/remote/index.html missing - the phone remote page will answer 404" >&2
  local set="build/Assets.xcassets/AppIcon.appiconset"
  mkdir -p "$set"
  local json='{"images":['
  local first=1
  for s in 16 32 128 256 512; do
    for k in 1 2; do
      local px=$((s * k)) f="icon_${s}x${s}@${k}x.png"
      # V10: the Kav icon (mac-app/icon = src/design/assets/out/app/mac-<px>.png, made by assets_export.py), the web icon as a fallback
      local own="icon/icon_${s}x${s}.png"
      [ $k = 2 ] && own="icon/icon_${s}x${s}@2x.png"
      if [ -f "$own" ]; then cp "$own" "$set/$f"
      else sips -z "$px" "$px" "$WEB/icon-512.png" --out "$set/$f" >/dev/null 2>&1 || sips -z "$px" "$px" "$WEB/icon-512.png" --out "$set/$f"; fi
      [ $first = 1 ] || json="$json,"
      first=0
      json="$json{\"filename\":\"$f\",\"idiom\":\"mac\",\"scale\":\"${k}x\",\"size\":\"${s}x${s}\"}"
    done
  done
  echo "$json],\"info\":{\"author\":\"xcode\",\"version\":1}}" > "$set/Contents.json"
  echo '{"info":{"author":"xcode","version":1}}' > build/Assets.xcassets/Contents.json
  vlckit
  xcodegen generate --spec project.yml
  echo "prepared: BN Stream for Mac $TN_VERSION ($TN_BUILD), $(find build/web -type f | wc -l | tr -d ' ') web files"
}

show_errors() { grep -E "error:|fatal" -A4 "$1" | head -120 || true; echo "--- last lines of $1"; tail -25 "$1"; }

app() {
  [ -d BNStream.xcodeproj ] || prepare
  xcodebuild -project BNStream.xcodeproj -scheme BNStream -configuration Release -destination 'generic/platform=macOS' \
    -derivedDataPath build/dd ARCHS="arm64 x86_64" ONLY_ACTIVE_ARCH=NO CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO \
    build > build/xcodebuild.log 2>&1 || { show_errors build/xcodebuild.log; exit 1; }
  local a="build/dd/Build/Products/Release/BN Stream.app"
  [ -d "$a" ] || { echo "no app" >&2; exit 1; }
  # ad-hoc signature: an arm64 Mac refuses to run code with none; it is not a developer signature (Gatekeeper still asks)
  codesign --force --deep --sign - "$a"
  rm -rf build/out && mkdir -p build/out && cp -R "$a" build/out/
  rm -f "$ZIP"
  (cd build/out && ditto -c -k --sequesterRsrc --keepParent "BN Stream.app" "$ZIP")
  echo "zip: $ZIP ($(du -h "$ZIP" | cut -f1))"
}

case "${1:-}" in
  prepare) prepare ;;
  app) app ;;
  version) echo "$TN_VERSION" ;;
  vlcsha) echo "$VLCKIT_SHA" ;;
  *) echo "usage: $0 prepare | app | version | vlcsha" >&2; exit 2 ;;
esac
