"""python3 src/qa/t_android_ci_net.py - 11.10.0: android/ci/smoke.py tells an emulator without network from a failing
app (net_verdict / validated / app_error), without an emulator: adb and the page are replaced. Ends with "t_android_ci_net OK"."""
import os
import sys
import types

sys.dont_write_bytecode = True                      # no __pycache__ inside android/ci

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.modules.setdefault("websocket", types.ModuleType("websocket"))      # smoke.py imports websocket-client
sys.path.insert(0, os.path.join(ROOT, "android", "ci"))
import smoke  # noqa: E402

n = 0


def ok(c, m):
    global n
    assert c, m
    n += 1


# ---- Android's own verdict on the network (dumpsys connectivity)
VAL = "  NetworkAgentInfo{network{100}  handle{432902426637}  ni{WIFI CONNECTED extra: } nc{[ Transports: WIFI Capabilities: NOT_METERED&INTERNET&NOT_RESTRICTED&TRUSTED&NOT_VPN&VALIDATED&NOT_ROAMING&FOREGROUND] }}"
NOVAL = VAL.replace("&VALIDATED", "")
REQ = "  NetworkRequest [ REQUEST id=1, [ Capabilities: INTERNET&NOT_RESTRICTED&TRUSTED&VALIDATED Uid: 10123] ]"
ok(smoke.validated("Current Networks:\n" + VAL), "a validated network is online")
ok(not smoke.validated("Current Networks:\n" + NOVAL + "\n  everValidated{true} lastValidated{false}"), "connected but not validated is not online")
ok(not smoke.validated(REQ), "a request that asks for VALIDATED is not a network")
ok(not smoke.validated(NOVAL.replace("NOT_VPN", "NOT_VPN&PARTIAL_CONNECTIVITY")), "partial connectivity is not online")
ok(smoke.validated("NetworkAgentInfo [WIFI () - 100] Capabilities: NOT_METERED&INTERNET&NOT_RESTRICTED&TRUSTED&NOT_VPN&VALIDATED"), "Android 7 format")
ok(not smoke.validated(""), "no dump")

# ---- page errors that are never skipped
ok(smoke.app_error({"__err": "TN is not defined"}), "a script error is the app's")
ok(smoke.app_error({"__err": "Cannot read properties of undefined (reading 'diagnose')"}), "a missing function is the app's")
ok(not smoke.app_error({"__err": "connect timeout"}), "a network timeout is not an app error")
ok(not smoke.app_error({"__err": "lost: socket closed"}), "a lost DevTools socket is not an app error")
ok(not smoke.app_error({"reason": {"why": "offline"}}), "a result without a page error")
ok(not smoke.app_error(None), "no result")

# ---- the verdict
OFF = lambda: {"online": False, "how": "not validated"}   # noqa: E731
ON = lambda: {"online": True, "how": "validated"}         # noqa: E731
DIAG_OFF = {"reason": {"why": "offline"}, "reachable": []}
DIAG_OK = {"reason": None, "reachable": [2, 4]}
judge = lambda d: isinstance(d, dict) and d.get("reason") is None and len(d.get("reachable") or []) >= 1   # noqa: E731


def seq(*results):
    it = iter(results)
    return lambda: next(it)


v, info, _ = smoke.net_verdict(seq(DIAG_OK), judge, probe=OFF, wait=lambda s: OFF())
ok(v == "pass", "a passing check passes, whatever the network")
v, info, _ = smoke.net_verdict(seq(DIAG_OFF), judge, probe=OFF, wait=lambda s: OFF())
ok(v == "skip" and info["device_net"]["online"] is False, "the emulator itself offline (also after the wait): skipped")
v, info, _ = smoke.net_verdict(seq(DIAG_OFF), judge, probe=ON, wait=lambda s: 1 / 0)
ok(v == "fail" and info["device_net"]["online"], "the device online but the app says offline: a real failure (no wait)")
v, info, _ = smoke.net_verdict(seq(DIAG_OFF, DIAG_OK), judge, probe=OFF, wait=lambda s: ON())
ok(v == "pass" and info["first_try_offline"] == DIAG_OFF, "network back after the wait: the second try passes")
v, info, _ = smoke.net_verdict(seq(DIAG_OFF, DIAG_OFF), judge, probe=OFF, wait=lambda s: ON())
ok(v == "fail", "network back after the wait, the app still fails: a real failure")
v, info, _ = smoke.net_verdict(seq({"__err": "TG.diagnose is not a function"}), judge, probe=lambda: 1 / 0, wait=lambda s: 1 / 0)
ok(v == "fail", "an error of the page is never skipped, not even offline")

# ---- the run: a skipped check does not fail it; the workflow keeps the release gate
src = open(os.path.join(ROOT, "android", "ci", "smoke.py"), encoding="utf-8").read()
ok('all(c["ok"] or c.get("skipped") for c in rep["checks"])' in src, "skipped checks do not fail the run")
for name in ("Telegram: diagnose()", "Telegram: MTProto", "service worker active", "built-in helper", "player plays", "every page draws"):
    ok(('netcheck("' + name) in src, name + ": judged with the device's network")
ok('check("Telegram: sign-in page draws"' in src and 'check("app starts (debug build)"' in src, "checks without network stay plain checks")
wf = open(os.path.join(ROOT, ".github", "workflows", "android.yml"), encoding="utf-8").read()
ok('[ "$GATE" = "ok" ]' in wf and '"phone", "tablet", "tv"' in wf, "the APK is published only when phone / tablet / TV really passed the Telegram checks")
ok('"SKIP" if c.get("skipped")' in wf, "the report shows SKIP")
print("t_android_ci_net OK (%d checks)" % n)
