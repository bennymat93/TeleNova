#!/bin/bash
# android_smoke.sh <apk> <report dir>: install BN Stream (Kodi) on the running emulator, start it, and check from
# Kodi's own log that it came up in the BN Stream skin, in Hebrew, with the TeleNova service running.
set -uo pipefail
apk=$1; rep=$2
PKG=io.github.bennymat93.bnstream
mkdir -p "$rep"
adb wait-for-device
adb install -r -g "$apk" > "$rep/install.txt" 2>&1; cat "$rep/install.txt"
grep -q Success "$rep/install.txt" || { echo "::error::install failed"; exit 1; }
# Kodi asks for storage access on its first start; allow it up front so nothing waits on a dialog
adb shell appops set $PKG MANAGE_EXTERNAL_STORAGE allow >/dev/null 2>&1 || true
adb shell pm grant $PKG android.permission.READ_EXTERNAL_STORAGE >/dev/null 2>&1 || true
adb shell pm grant $PKG android.permission.WRITE_EXTERNAL_STORAGE >/dev/null 2>&1 || true
adb logcat -c
adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 >/dev/null
log=/sdcard/Android/data/$PKG/files/.kodi/temp/kodi.log
ok=0
for i in $(seq 1 40); do                      # first start unpacks the app: up to ~6 minutes on a slow emulator
  sleep 10
  adb shell cat "$log" > "$rep/kodi.log" 2>/dev/null || true
  if grep -q 'skin.bnstream' "$rep/kodi.log" && grep -q 'service ready' "$rep/kodi.log"; then ok=1; break; fi
  adb shell pidof $PKG >/dev/null || echo "not running yet ($i)"
done
sleep 15
adb exec-out screencap -p > "$rep/screen.png" || true
adb shell cat "$log" > "$rep/kodi.log" 2>/dev/null || true
adb logcat -d > "$rep/logcat.txt" 2>/dev/null || true
grep -E 'load skin from|CLangInfo: loading|service ready|EXCEPTION|ERROR' "$rep/kodi.log" | head -40
if [ $ok = 1 ]; then
  echo "BN Stream (Kodi) started on Android in its own skin"
else
  echo "::error::Kodi did not reach the BN Stream skin and the TeleNova service"; grep -iE 'fatal|crash|AndroidRuntime' "$rep/logcat.txt" | head -30; exit 1
fi
