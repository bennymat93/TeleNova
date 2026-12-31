#!/bin/sh
# Both runs of android/ci/smoke.py on one emulator: the live site (what users get today) and the built-in copy of this
# commit's web/ (what the next release brings). Usage: sh android/ci/run_smoke.sh <name>
N="$1"; A=0
python android/ci/smoke.py apks/debug.apk "reports/$N/live/report.json" apks/TeleNova.apk > "smoke-live.log" 2>&1 || { python android/ci/annotate.py smoke-live.log "smoke $N live"; A=1; }
python android/ci/smoke.py apks/debug.apk "reports/$N/bundled/report.json" --bundled > "smoke-bundled.log" 2>&1 || { python android/ci/annotate.py smoke-bundled.log "smoke $N bundled"; A=1; }
grep -hE '^(PASS|FAIL|SKIP|SMOKE|device|file types|  file )' smoke-live.log smoke-bundled.log | cut -c1-300
exit $A
