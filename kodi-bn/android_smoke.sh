#!/bin/bash
# android_smoke.sh <apk> <report dir> [abi]: (abi: which libraries of the universal APK to install, e.g. armeabi-v7a)
# install BN Stream (Kodi) on the running emulator, start it, and check from
# Kodi's own log that it came up in the BN Stream skin, in Hebrew, with the TeleNova service running.
set -uo pipefail
apk=$1; rep=$2; abi=${3:-}
PKG=io.github.bennymat93.bnstream
mkdir -p "$rep"
adb wait-for-device
adb install -r -g ${abi:+--abi "$abi"} "$apk" > "$rep/install.txt" 2>&1; cat "$rep/install.txt"
grep -q Success "$rep/install.txt" || { echo "::error::install failed"; exit 1; }
[ -n "$abi" ] && { adb shell dumpsys package $PKG | grep -i "primaryCpuAbi" | tee "$rep/abi.txt"; grep -q "$abi" "$rep/abi.txt" || { echo "::error::installed without $abi"; exit 1; }; }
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
  # Kodi writes its log to logcat too (tag "Kodi"); the file under Android/data is closed to adb on Android 11+
  { adb shell cat "$log" 2>/dev/null; adb logcat -d -v brief -s Kodi:V 2>/dev/null; } > "$rep/kodi.log" || true
  if grep -q 'skin.bnstream' "$rep/kodi.log" && grep -q 'service ready' "$rep/kodi.log"; then ok=1; break; fi
  adb shell pidof $PKG >/dev/null || echo "not running yet ($i)"
done
sleep 15
adb exec-out screencap -p > "$rep/screen.png" || true
{ adb shell cat "$log" 2>/dev/null; adb logcat -d -v brief -s Kodi:V 2>/dev/null; } > "$rep/kodi.log" || true
adb logcat -d > "$rep/logcat.txt" 2>/dev/null || true
grep -E 'load skin from|CLangInfo: loading|service ready|EXCEPTION|ERROR' "$rep/kodi.log" | head -40
# a script error's traceback follows its EXCEPTION line
grep -A14 'PythonToCppException' "$rep/kodi.log" | head -45
crash_dump() {
  echo "--- crash buffer"; adb logcat -d -b crash 2>/dev/null | tail -80
  echo "--- tombstones / native"; adb logcat -d 2>/dev/null | grep -E 'DEBUG|libc +:|F/|Fatal signal|backtrace|#[0-9]{2} pc|lowmemorykiller|Low on memory|am_kill|ANR in' | tail -80
  echo "--- kodi.log"; { adb shell cat "$log" 2>/dev/null; adb logcat -d -v brief -s Kodi:V 2>/dev/null; } | tail -60
}
if [ $ok = 1 ]; then
  echo "BN Stream (Kodi) started on Android in its own skin"
  # Benny (Dec 18): on his streamer the app closes every few minutes. It stays up here for STAY seconds while the
  # remote walks the home screen and opens a few lists; the process must still be the same one at the end.
  # pidof can answer nothing on newer Android (seen on the API 36 TV image): ps is the fallback, and with no
  # process found at the start the stay test says so instead of comparing two empty answers
  pidf() { local p; p=$(adb shell pidof $PKG 2>/dev/null | tr -d '\r'); [ -n "$p" ] || \
    p=$(adb shell ps -A 2>/dev/null | tr -d '\r' | awk -v n=$PKG '$NF==n{print $2; exit}'); echo "$p"; }
  pid0=$(pidf)
  if [ -z "$pid0" ]; then echo "::error::BN Stream has no process to watch right after it started"; crash_dump; exit 1; fi
  stay=${STAY:-480}; t=0; exits=0; keys=(22 22 23 4 20 23 4 21 23 4 19 22 23 4)
  while [ $t -lt $stay ]; do
    sleep 15; t=$((t+15))
    adb shell input keyevent ${keys[$(( (t/15) % ${#keys[@]} ))]} >/dev/null 2>&1 || true
    pid=$(pidf)
    if [ "$pid" != "$pid0" ] && [ -z "$pid" ] && [ $exits -lt 3 ] && \
       adb logcat -d -v brief -s Kodi:V 2>/dev/null | grep -q 'XBMCApp: Finishing the activity'; then
      # Back on the home screen opens the power menu and a later OK in the walk can pick Exit: that is a clean
      # exit (Kodi says it finishes the activity and saves its settings), not a crash. Start the app again and go on.
      exits=$((exits+1)); echo "the key walk left through the power menu at ${t}s (clean exit $exits), starting BN Stream again"
      adb logcat -c 2>/dev/null || true
      adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 || true
      sleep 20; pid=$(pidf); pid0=$pid
      [ -n "$pid" ] && continue
    fi
    if [ "$pid" != "$pid0" ]; then
      echo "::error::BN Stream closed after ${t}s (process $pid0 -> ${pid:-none})"
      adb logcat -d > "$rep/logcat.txt" 2>/dev/null || true
      crash_dump; exit 1
    fi
    adb shell dumpsys meminfo $PKG 2>/dev/null | grep -m1 'TOTAL' | sed "s/^/memory at ${t}s: /" || true
  done
  adb exec-out screencap -p > "$rep/screen-after.png" || true
  echo "BN Stream ran ${stay}s without closing (process $pid0)"
else
  echo "::error::Kodi did not reach the BN Stream skin and the TeleNova service"
  # the report artifact is not always reachable, so put the evidence in the job log itself
  echo "--- process"; adb shell pidof $PKG || echo "(not running)"
  echo "--- abi"; adb shell getprop ro.product.cpu.abilist; adb shell pm dump $PKG 2>/dev/null | grep -m3 -E 'primaryCpuAbi|versionName|codePath'
  echo "--- crash buffer"; adb logcat -d -b crash 2>/dev/null | tail -60
  # everything the app's own processes logged (the JNI abort's Java exception sits just before it)
  for pid in $(grep -oE "Start proc [0-9]+:$PKG/" "$rep/logcat.txt" | grep -oE '[0-9]+' | sort -u); do
    echo "--- app process $pid"
    grep -E "^[0-9-]+ [0-9:.]+ +$pid " "$rep/logcat.txt" | grep -vE ' (x|r)[0-9]+ +[0-9a-f]{16}' | grep -iE 'exception|error|not find|didn.t find|caused by|at [a-z]|JNI|abort|kodi|class' | tail -60
  done
  echo "--- kodi.log"; tail -40 "$rep/kodi.log" 2>/dev/null || echo "(no kodi.log at $log)"
  adb shell ls -la /sdcard/Android/data/$PKG/files 2>&1 | head
  exit 1
fi
