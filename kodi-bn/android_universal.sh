#!/bin/bash
# One Android APK for every device (Benny, Dec 18: "universal compatibility for both and for every Android device"):
# the arm64-v8a APK from android.sh plus the native libraries (lib/<abi>/) of the armeabi-v7a and x86_64 APKs.
# Android picks the libraries of the device's own ABI at install time, so the same file runs on 64-bit and 32-bit ARM
# boxes, phones and TVs, and on x86_64. Everything else in Kodi's per-ABI APKs is the same apart from compiled Python
# caches, Python's build-host sysconfig and the joystick add-on's <platform> tag, which says "android-aarch64" in the
# arm64 APK; it becomes "android" (every Android ABI), or Kodi would turn the add-on off on a 32-bit box.
# Usage: android_universal.sh <arm64-v8a.apk> <out-unsigned.apk> [other-abi.apk ...]   (sign after this script)
set -euo pipefail
base=$1; out=$2; shift 2
work=$(mktemp -d)
cp "$base" "$work/u.apk"
# the old signature goes; the workflow signs the merged file
zip -q -d "$work/u.apk" 'META-INF/*.SF' 'META-INF/*.RSA' 'META-INF/*.EC' 'META-INF/*.DSA' 'META-INF/MANIFEST.MF' || true
for apk in "$@"; do
  mkdir -p "$work/x"
  unzip -q -o "$apk" 'lib/*' -d "$work/x"
done
if [ -d "$work/x/lib" ]; then
  for d in "$work"/x/lib/*/; do
    abi=$(basename "$d")
    unzip -Z1 "$work/u.apk" | grep -q "^lib/$abi/" && { echo "lib/$abi already in the base APK; skipped"; continue; }
    (cd "$work/x" && zip -q -r -9 "$work/u.apk" "lib/$abi")
    echo "added lib/$abi ($(ls "$d" | wc -l) libraries)"
  done
fi
# the joystick add-on: one platform tag for every ABI
j=assets/addons/peripheral.joystick/addon.xml
mkdir -p "$work/j/$(dirname $j)"
unzip -q -p "$work/u.apk" "$j" | sed -E 's#<platform>android-[a-z0-9_-]+</platform>#<platform>android</platform>#' > "$work/j/$j"
grep -q '<platform>android</platform>' "$work/j/$j" || { echo "joystick add-on: no platform tag changed" >&2; exit 1; }
(cd "$work/j" && zip -q "$work/u.apk" "$j")
abis=$(unzip -Z1 "$work/u.apk" | sed -n 's#^lib/\([^/]*\)/.*#\1#p' | sort -u | tr '\n' ' ')
echo "ABIs in the universal APK: $abis"
for need in arm64-v8a armeabi-v7a; do
  case " $abis " in *" $need "*) ;; *) echo "universal APK lacks $need" >&2; exit 1;; esac
done
mv "$work/u.apk" "$out"
rm -rf "$work"
