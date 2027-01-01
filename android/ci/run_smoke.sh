#!/bin/sh
# Both runs of android/ci/smoke.py on one emulator: the live site (what users get today) and the built-in copy of this
# commit's web/ (what the next release brings). Usage: sh android/ci/run_smoke.sh <name>
# 12.0: each result is printed as it comes, so a run that is cut off still says how far it got
N="$1"; A=0
run() {
  log="smoke-$1.log"; shift
  python -u android/ci/smoke.py "$@" > "$log" 2>&1 &
  P=$!
  tail -n +1 -f --pid="$P" "$log" | grep --line-buffered -E '^(PASS|FAIL|SKIP|SMOKE|device|file types|  file )' | cut -c1-300
  wait "$P"
}
run live apks/debug.apk "reports/$N/live/report.json" apks/TeleNova.apk || { python android/ci/annotate.py smoke-live.log "smoke $N live"; A=1; }
run bundled apks/debug.apk "reports/$N/bundled/report.json" --bundled || { python android/ci/annotate.py smoke-bundled.log "smoke $N bundled"; A=1; }
exit $A
