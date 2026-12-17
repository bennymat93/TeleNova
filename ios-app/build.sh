#!/bin/bash
# TeleNova iOS app - build script. Needs a Mac with Xcode and XcodeGen (brew install xcodegen); on this project it
# runs in GitHub Actions (.github/workflows/ios-app.yml), because the development PC is Windows.
#
#   ./build.sh prepare      copy web/ into build/web, make the icon, write TeleNova.xcodeproj
#   ./build.sh ipa          unsigned device build -> build/TeleNova-Web-<version>.ipa
#   ./build.sh sim <udid>   simulator build -> build/sim/TeleNova.app (installed and started by the workflow)
#   ./build.sh test [udid]  V10: unit tests of the device profile (Tests/DeviceProfileTests.swift) on a simulator
#
# The web files are copied from ../web at build time and never edited here.
# Version: ios-app/VERSION (file name ios/TeleNova-Web-<version>.ipa, release tag ios-<version>-b<build>).
set -euo pipefail
cd "$(dirname "$0")"
HERE="$(pwd)"
WEB="$HERE/../web"

# the app's own version (the owner's numbering, since 2.0): ios-app/VERSION. The web version is only reported.
# ios-app/VERSION holds the series (2.6); every release adds the next number: 2.6.1, 2.6.2, ... The workflow works the
# number out from the releases already published and passes the full version in TN_VERSION.
TN_VERSION="${TN_VERSION:-$(tr -d ' \r\n' < "$HERE/VERSION")}"
[ -n "$TN_VERSION" ] || { echo "ios-app/VERSION is empty" >&2; exit 1; }
WEB_VERSION="$(sed -n "s/.*WEB_VERSION *= *'\([0-9][0-9.]*\)'.*/\1/p" "$WEB/version.js" | head -1)"
export TN_VERSION
export TN_BUILD="${TN_BUILD:-${GITHUB_RUN_NUMBER:-1}}"
IPA="$HERE/build/TeleNova-Web-$TN_VERSION.ipa"

# 11.2.x: MobileVLCKit (VLCKit 3.x for iOS) - the same file CocoaPods installs (pod MobileVLCKit 3.7.5), from
# download.videolan.org, checked against the sha256 of the podspec; kept in build/vendor between builds
VLCKIT_URL="https://download.videolan.org/pub/cocoapods/prod/MobileVLCKit-3.7.5-a213fd11-6de05adc.tar.xz"
VLCKIT_SHA="a76f7a6cfcde4209b56f943e6e18400659d8a7a93ff482f8b1d059468d11e6be"
vlckit() {
  [ -f build/vendor/MobileVLCKit.xcframework/Info.plist ] && return 0
  mkdir -p build/vendor
  local tarball="build/vendor/vlckit.tar.xz"
  curl -fsSL --retry 3 -o "$tarball" "$VLCKIT_URL"
  echo "$VLCKIT_SHA  $tarball" | shasum -a 256 -c - || { echo "MobileVLCKit checksum mismatch" >&2; rm -f "$tarball"; exit 1; }
  rm -rf build/vendor/x && mkdir -p build/vendor/x
  tar -xJf "$tarball" -C build/vendor/x "MobileVLCKit-binary/MobileVLCKit.xcframework"
  rm -rf build/vendor/MobileVLCKit.xcframework
  mv build/vendor/x/MobileVLCKit-binary/MobileVLCKit.xcframework build/vendor/
  rm -rf build/vendor/x "$tarball"
  echo "MobileVLCKit 3.7.5 ready"
}

prepare() {
  rm -rf build/web build/Assets.xcassets build/Info.plist TeleNova.xcodeproj
  mkdir -p build/web
  # the site as published, without its tests and notes
  # 11.14.1: the decoders' wasm64 builds (*-64.wasm) are never loaded (compat.js asks for -simd, -atomic or plain)
  rsync -a --exclude '_t' --exclude 'tests' --exclude '*.md' --exclude '.DS_Store' --exclude 'vendor/libmedia-*/**/*-64.wasm' "$WEB/" build/web/
  [ -f build/web/index.html ] && [ -f build/web/app.js ] && [ -f build/web/sw.js ] || { echo "web copy is incomplete" >&2; exit 1; }
  # 11.5: the phone remote page (web/remote/) is served by the app itself from build/web/remote (RemoteHost.swift)
  [ -f build/web/remote/index.html ] || echo "note: web/remote/index.html missing - the phone remote page will answer 404" >&2

  local icons="build/Assets.xcassets/AppIcon.appiconset" color="build/Assets.xcassets/LaunchBG.colorset"
  mkdir -p "$icons" "$color"
  # 1024 px, no alpha channel (through JPEG and back), from the web icon
  # V10: the Kav app icon (copy of src/design/assets/out/app/ios-1024.png, ios-app/icon/AppIcon-1024.png), the web icon only as a fallback
  local src="$WEB/icon-512.png"
  [ -f icon/AppIcon-1024.png ] && src="icon/AppIcon-1024.png"
  sips -s format jpeg -s formatOptions 100 -z 1024 1024 "$src" --out build/icon.jpg >/dev/null
  sips -s format png build/icon.jpg --out "$icons/icon-1024.png" >/dev/null
  rm -f build/icon.jpg
  cat > "$icons/Contents.json" <<'JSON'
{"images":[{"filename":"icon-1024.png","idiom":"universal","platform":"ios","size":"1024x1024"}],"info":{"author":"xcode","version":1}}
JSON
  cat > "$color/Contents.json" <<'JSON'
{"colors":[{"idiom":"universal","color":{"color-space":"srgb","components":{"red":"0x0B","green":"0x0D","blue":"0x12","alpha":"1.000"}}}],"info":{"author":"xcode","version":1}}
JSON
  echo '{"info":{"author":"xcode","version":1}}' > build/Assets.xcassets/Contents.json
  vlckit
  xcodegen generate --spec project.yml
  echo "prepared: BN Stream $TN_VERSION ($TN_BUILD), bundled web $WEB_VERSION, $(find build/web -type f | wc -l | tr -d ' ') web files"
}

NOSIGN=(CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= CODE_SIGN_ENTITLEMENTS= DEVELOPMENT_TEAM=)

show_errors() {
  grep -E "error:|error :|fatal" -A4 "$1" | head -120 || true
  echo "--- last lines of $1"; tail -25 "$1"
}

ipa() {
  [ -d TeleNova.xcodeproj ] || prepare
  xcodebuild -project TeleNova.xcodeproj -scheme TeleNova -configuration Release -sdk iphoneos \
    -destination 'generic/platform=iOS' -derivedDataPath build/dd "${NOSIGN[@]}" build > build/xcodebuild-ipa.log 2>&1     || { show_errors build/xcodebuild-ipa.log; exit 1; }
  local app="build/dd/Build/Products/Release-iphoneos/TeleNova.app"
  [ -f "$app/TeleNova" ] || { echo "no app binary" >&2; exit 1; }
  # nothing that would get in the way of signing it again
  rm -rf "$app/_CodeSignature" "$app/embedded.mobileprovision"
  rm -rf build/ipa && mkdir -p build/ipa/Payload
  cp -R "$app" build/ipa/Payload/
  rm -f "$IPA"
  (cd build/ipa && zip -qry "$IPA" Payload)
  echo "ipa: $IPA ($(du -h "$IPA" | cut -f1))"
}

sim() {
  [ -d TeleNova.xcodeproj ] || prepare
  local dest="generic/platform=iOS Simulator"
  [ -n "${1:-}" ] && dest="id=$1"
  xcodebuild -project TeleNova.xcodeproj -scheme TeleNova -configuration Debug -sdk iphonesimulator \
    -destination "$dest" -derivedDataPath build/ddsim "${NOSIGN[@]}" build > build/xcodebuild-sim.log 2>&1     || { show_errors build/xcodebuild-sim.log; exit 1; }
  rm -rf build/sim && mkdir -p build/sim
  cp -R build/ddsim/Build/Products/Debug-iphonesimulator/TeleNova.app build/sim/
  echo "simulator app: build/sim/TeleNova.app"
}

unittest() {
  [ -d TeleNova.xcodeproj ] || prepare
  local dest="platform=iOS Simulator,name=iPhone 15"
  [ -n "${1:-}" ] && dest="id=$1"
  xcodebuild -project TeleNova.xcodeproj -scheme TeleNovaTests -sdk iphonesimulator -destination "$dest"     -derivedDataPath build/ddtest "${NOSIGN[@]}" test > build/xcodebuild-test.log 2>&1     || { show_errors build/xcodebuild-test.log; exit 1; }
  grep -E "Executed [0-9]+ tests" build/xcodebuild-test.log | tail -1
}

case "${1:-}" in
  prepare) prepare ;;
  ipa) ipa ;;
  sim) sim "${2:-}" ;;
  test) unittest "${2:-}" ;;
  version) echo "$TN_VERSION" ;;
  vlcsha) echo "$VLCKIT_SHA" ;;
  *) echo "usage: $0 prepare | ipa | sim [udid] | test [udid] | version | vlcsha" >&2; exit 2 ;;
esac
