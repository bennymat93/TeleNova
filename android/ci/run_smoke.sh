#!/bin/sh
# Both runs of android/ci/smoke.py on one emulator: the live site (what users get today) and the built-in copy of this
# commit's web/ (what the next release brings). Usage: sh android/ci/run_smoke.sh <name>
# 12.0: the lines are shown while it runs (a run that was stopped at the job's limit used to leave no word of where it was),
# and each run ends by itself before that limit.
N="$1"; A=0
one() {      # <live|bundled> <limit in seconds> [arguments]
  M="$1"; L="$2"; shift 2; rm -f "code-$M"
  { timeout -k 20 "$L" python -u android/ci/smoke.py apks/debug.apk "reports/$N/$M/report.json" "$@" 2>&1; echo $? > "code-$M"; } |
    tee "smoke-$M.log" | grep --line-buffered -E '^(PASS|FAIL|SKIP|SMOKE|device|file types|  file )' | cut -c1-300
  [ "$(cat "code-$M")" = 0 ] || { [ "$(cat "code-$M")" = 124 ] && echo "FAIL smoke $N $M: not finished after $L s"; python android/ci/annotate.py "smoke-$M.log" "smoke $N $M"; A=1; }
}
one live 780 apks/TeleNova.apk
one bundled 1800 --bundled
exit $A
