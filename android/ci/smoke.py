"""Emulator smoke test of the Android app, with a REAL Telegram connection check (no account, no phone number).

    python android/ci/smoke.py <debug.apk> <report.json> [<release.apk>] [--bundled]

--bundled: the app is set to its built-in copy of web/ (app menu "Content source"), so the checks run on the web/
of the commit being built instead of the live site - a web change is checked inside the app before it is released.

Run by .github/workflows/android.yml on each emulator of its matrix (phone, tablet, TV). Steps:
  1. installs the debug APK (WebView debugging is on only in debug builds), starts it, waits for the page;
  2. drives the page over the WebView DevTools socket (adb forward) and checks: the app markers, the web version, that
     the Telegram module loads, TG.diagnose() (browser abilities, clock, every Telegram DC over wss://, as the sign-in
     screen's "connection check" does), and a real MTProto round trip from inside the app's WebView: GramJS connects
     to Telegram, makes an auth key, and sends one request with a deliberately invalid API id - Telegram's answer
     API_ID_INVALID proves the whole encrypted path works. No sign-in, no credentials, nothing is kept;
  3. opens the Telegram sign-in page (#/tglogin) and checks that it draws;
  4. with a release APK: installs it too and checks that it starts (same key as the published app when signed).
The result goes to <report.json>; a screenshot of each step next to it. Exit code 1 when a check failed.
11.10.0: the checks that need the internet are judged with the emulator's own network (net_verdict): an emulator that
is offline by itself (after its network was brought back once) gets SKIP, never the app; a SKIP does not fail the run,
and .github/workflows/android.yml publishes only when phone / tablet / TV really passed the Telegram checks somewhere.
"""
import json, os, re, subprocess, sys, time, urllib.request

import websocket  # pip install websocket-client

PKG_DEBUG = "io.github.bennymat93.telenova.debug"
PKG = "io.github.bennymat93.telenova"
ACT = "io.github.bennymat93.telenova.MainActivity"
PORT = 9222
BUNDLED = False


def adb(*a, check=True, timeout=120):
    r = subprocess.run(["adb"] + list(a), capture_output=True, text=True, timeout=timeout)
    if check and r.returncode != 0:
        raise RuntimeError("adb %s: %s %s" % (" ".join(a), r.stdout[-400:], r.stderr[-400:]))
    return r.stdout


# --- 11.10.0: the emulator's OWN network, judged outside the app ------------------------------------------------------
# A CI emulator sometimes boots without a working network (seen on the phone image, API 35: "Telegram diagnose ...
# offline", "MTProto connect ... offline" while every other emulator passed), and that blocked the release. The checks
# that need the internet now look at the device itself when they fail: Android's own verdict (the default network is
# VALIDATED by the system's connectivity check) or a plain TCP connection / ping from the device shell. Only when the
# device itself is offline - after trying to bring its network back - is such a check SKIPPED; a device that is online
# while the app's check fails is a real FAIL, and so is an app error that is not about the network.
NET_TARGETS = [("149.154.167.51", 443), ("1.1.1.1", 443)]          # Telegram DC 2, Cloudflare


def validated(dump):
    """True when `dumpsys connectivity` shows a connected network the system has VALIDATED (reached the internet).
    Only the networks' own lines count (NetworkAgentInfo): requests that merely ask for VALIDATED do not. Pure."""
    for line in (dump or "").splitlines():
        if "NetworkAgentInfo" in line and re.search(r"(?<![A-Za-z_])VALIDATED(?![A-Za-z_])", line):
            return True
    return False


def device_net():
    """{online, how}: the emulator's own network now (never the app's)."""
    how = []
    try:
        if validated(adb("shell", "dumpsys", "connectivity", check=False, timeout=60)):
            return {"online": True, "how": "validated"}
        how.append("not validated")
    except Exception as e:
        how.append("dumpsys: " + str(e)[:80])
    for host, port in NET_TARGETS:
        try:
            out = adb("shell", "(toybox nc -w 5 -q 1 %s %d </dev/null >/dev/null 2>&1 || nc -w 5 -q 1 %s %d </dev/null >/dev/null 2>&1) && echo TN_NET_OK"
                      % (host, port, host, port), check=False, timeout=30)
            if "TN_NET_OK" in out:
                return {"online": True, "how": "tcp %s:%d" % (host, port)}
        except Exception:
            pass
    try:
        if " 0% packet loss" in adb("shell", "ping", "-c", "1", "-W", "5", "8.8.8.8", check=False, timeout=30):
            return {"online": True, "how": "ping"}
    except Exception:
        pass
    how.append("no tcp / ping")
    return {"online": False, "how": ", ".join(how)}


def revive_net():
    """Asks the emulator to bring its network back (Wi-Fi off / on, mobile data on, airplane mode off)."""
    for cmd in (["svc", "wifi", "disable"], ["svc", "wifi", "enable"], ["svc", "data", "enable"],
                ["cmd", "connectivity", "airplane-mode", "disable"]):
        try:
            adb("shell", *cmd, check=False, timeout=30)
        except Exception:
            pass
        time.sleep(2)


def wait_net(budget):
    """The device's network, waiting up to `budget` seconds (and reviving it once half of that has passed)."""
    end, revived, st = time.time() + budget, False, device_net()
    while not st["online"] and time.time() < end:
        if not revived and time.time() > end - budget / 2:
            revive_net()
            revived = True
        time.sleep(5)
        st = device_net()
    st["revived"] = revived
    return st


NET_WORDS = re.compile(r"offline|network|timeout|timed out|connect|socket|fetch|websocket|dns|unreachable|refused|reset|"
                       r"ERR_|ECONN|ENET|EHOST|abort|load|502|503|504", re.I)


def net_verdict(run, judge, probe=None, wait=None):
    """11.10.0: runs a check that needs the internet -> (verdict, info, result). Passed: "pass". Failed with an error of
    the page itself, or while the device is online: "fail". Failed while the device is offline: its network is brought
    back (up to 90 s) and the check runs once more - that try decides; still offline: "skip" (the emulator, not the app).
    probe / wait: device_net / wait_net (replaced in the unit test)."""
    probe = probe or device_net
    wait = wait or wait_net
    r = run()
    if judge(r):
        return "pass", r, r
    if app_error(r):
        return "fail", r, r
    st = probe()
    if st.get("online"):
        return "fail", {"result": r, "device_net": st}, r
    st = wait(90)
    if not st.get("online"):
        return "skip", {"result": r, "device_net": st}, r
    r2 = run()
    return ("pass" if judge(r2) else "fail"), {"result": r2, "first_try_offline": r, "device_net": st}, r2


def app_error(r):
    """An error of the page itself (a script error, a missing function) rather than of the network: never skipped. Pure."""
    err = str((r or {}).get("__err", "")) if isinstance(r, dict) else ""
    return bool(err) and not err.startswith("lost:") and not NET_WORDS.search(err)


def shot(outdir, name):
    try:
        with open(os.path.join(outdir, name + ".png"), "wb") as f:
            f.write(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True, timeout=60).stdout)
    except Exception:
        pass


def pid_of(pkg, wait=60):
    end = time.time() + wait
    while time.time() < end:
        p = adb("shell", "pidof", pkg, check=False).strip()
        if p:
            return p.split()[0]
        time.sleep(1)
    return ""


def devtools(pid, wait=90):
    """The page target of the app's WebView over the DevTools socket."""
    end = time.time() + wait
    last = ""
    while time.time() < end:
        socks = adb("shell", "cat", "/proc/net/unix", check=False)
        m = re.search(r"@(webview_devtools_remote_%s)\b" % pid, socks)
        if m:
            adb("forward", "tcp:%d" % PORT, "localabstract:" + m.group(1))
            try:
                pages = json.load(urllib.request.urlopen("http://127.0.0.1:%d/json" % PORT, timeout=10))
                for p in pages:
                    if p.get("type") == "page" and "/TeleNova/web/" in p.get("url", "") and p.get("webSocketDebuggerUrl"):
                        return p["webSocketDebuggerUrl"]
                last = json.dumps([p.get("url") for p in pages])
            except Exception as e:
                last = str(e)
        time.sleep(2)
    raise RuntimeError("no WebView page over DevTools: " + last)


class Page:
    def __init__(self, url, pid):
        self.ws = websocket.create_connection(url, timeout=150, suppress_origin=True)
        self.n = 0
        self.pid = pid

    def js(self, expr, timeout=120):
        """Evaluates an async expression in the page and returns its JSON value (once more after a lost socket /
        a page that was replaced meanwhile)."""
        for attempt in range(2):
            try:
                r = self._js(expr, timeout)
            except Exception as e:                     # the DevTools socket closed (the page was reloaded / replaced)
                r = {"__err": "lost: " + str(e)}
            if not (isinstance(r, dict) and ("lost:" in str(r.get("__err", "")) or "context" in str(r.get("__err", "")))) or attempt:
                return r
            time.sleep(5)
            try:
                self.ws = websocket.create_connection(devtools(self.pid), timeout=150, suppress_origin=True)
            except Exception as e:
                return {"__err": "reattach: " + str(e)}
        return r

    def _js(self, expr, timeout=120):
        self.n += 1
        body = "(async()=>{try{return JSON.stringify(await (async()=>{%s})())}catch(e){return JSON.stringify({__err:String(e&&e.message||e)})}})()" % expr
        self.ws.send(json.dumps({"id": self.n, "method": "Runtime.evaluate",
                                 "params": {"expression": body, "awaitPromise": True, "returnByValue": True, "timeout": timeout * 1000}}))
        end = time.time() + timeout + 10
        self.ws.settimeout(timeout + 10)               # 12.0: a page that froze is noticed at this check's own limit, not at 150 s
        while time.time() < end:
            msg = json.loads(self.ws.recv())
            if msg.get("id") == self.n:
                res = msg.get("result", {}).get("result", {})
                if "value" not in res:
                    return {"__err": json.dumps(msg)[:400]}
                return json.loads(res["value"]) if res["value"] is not None else None
        return {"__err": "timeout"}


# --- the checks run inside the page ---------------------------------------------------------------------------------
# (an old WebView gets the app's bridge a little after the page itself: waited for within the same minute)
JS_READY = """
for (let i = 0; i < 120; i++) { if (window.TN && TN.tg && window.TeleNovaAndroid === true && document.body && document.body.innerText.length > 20) break; await new Promise(r => setTimeout(r, 500)); }
return {ready: !!(window.TN && TN.tg), web: self.WEB_VERSION || '', android: window.TeleNovaAndroid === true,
        native: !!window.TeleNovaNative, shell: !!(window.TNShell && TNShell.android), ua: navigator.userAgent,
        early: !!window.__tnShellEarly, appVer: (window.TeleNovaNative && TeleNovaNative.version) || '',
        dataShell: document.documentElement.getAttribute('data-shell') || '', dev: document.documentElement.getAttribute('data-dev') || '',
        bigint: typeof BigInt === 'function', ws: typeof WebSocket === 'function', w: innerWidth, h: innerHeight};
"""
JS_DIAG = """
const TG = await TN.tg();
const d = await TG.diagnose({ms: 10000});
return {reason: d.reason, reachable: d.reachable, dcs: d.dcs.map(x => [x.dc, x.ok, x.ms, x.why]), checks: d.checks.map(c => [c.k, c.ok, c.info])};
"""
# a real MTProto round trip: auth key + one request with API id 1 (invalid on purpose) -> API_ID_INVALID from Telegram
JS_MTPROTO = """
const TG = await TN.tg();
await TG.loadLibs();
const G = window.GramJS, t0 = Date.now(), out = {lib: !!(G && G.TelegramClient)};
const cl = new G.TelegramClient(new G.sessions.StringSession(''), 1, '0123456789abcdef0123456789abcdef',
  {connectionRetries: 2, useWSS: true, deviceModel: 'BN Stream CI', appVersion: 'ci', systemVersion: 'Android emulator'});
try { cl.setLogLevel && cl.setLogLevel('none'); } catch (e) {}
const lim = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(what + ' timeout')), ms))]);
try {
  await lim(cl.connect(), 45000, 'connect');
  out.connected = true; out.connectMs = Date.now() - t0;
  out.authKey = !!(cl.session && cl.session.getAuthKey && cl.session.getAuthKey());
  out.dc = cl.session && cl.session.dcId;
  try { const r = await lim(cl.invoke(new G.Api.help.GetNearestDc()), 30000, 'request'); out.answer = 'ok:' + (r && r.country || ''); }
  catch (e) { out.answer = String(e && (e.errorMessage || e.message) || e); }
} catch (e) {
  out.error = String(e && (e.errorMessage || e.message) || e);
  // a GramJS that sends its first request inside connect(): Telegram's refusal of API id 1 is the same proof
  if (/API_ID_INVALID/.test(out.error)) { out.connected = true; out.answer = out.error; out.authKey = !!(cl.session && cl.session.getAuthKey && cl.session.getAuthKey()); }
}
out.ms = Date.now() - t0;
try { await lim(cl.destroy ? cl.destroy() : cl.disconnect(), 10000, 'close'); } catch (e) {}
return out;
"""
JS_LOGIN_PAGE = """
TN.go('#/tglogin');
for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 500)); if (location.hash.startsWith('#/tglogin') && document.body.innerText.length > 80) break; }
const t = document.body.innerText;
return {hash: location.hash, len: t.length, telegram: /telegram|טלגרם|Телеграм/i.test(t), state: (window.TG && TG.state()) || ''};
"""

JS_TORRENT = """
const T = window.TeleNovaNative && TeleNovaNative.torrent;
if (!T) return {v: 0};
const c = await T.call({do: 'caps'}), h = '0123456789abcdef0123456789abcdef01234567';
const m = await T.call({do: 'meta', link: 'magnet:?xt=urn:btih:' + h, ms: 6000});
try { await T.call({do: 'close', hash: h}); } catch (e) {}
return Object.assign({}, m, {v: c && c.v});
"""

# every page of the app, one after the other: each must draw, and no new error may appear (page errors, rejected
# promises, the app's own fault log)
ROUTES = ["home", "search", "movies", "tv", "live", "radio", "youtube", "telegram", "library", "catalog", "browse", "topics",
          "watch", "hub", "find", "mysources", "srcedit", "srccheck", "drives", "gdrive", "services", "aio", "backup",
          "device", "devcheck", "status", "stats", "info", "help", "sleep", "archscan", "faults", "tglogin", "ha"]
JS_ROUTES = """
const errs = [];
window.addEventListener('error', (e) => errs.push(String(e.message || e.type) + ' @' + location.hash));
window.addEventListener('unhandledrejection', (e) => errs.push('rejected: ' + String(e.reason && (e.reason.message || e.reason)) + ' @' + location.hash));
try { await TN.load('faultlog'); } catch (e) {}
const f0 = self.TNFaults ? TNFaults.list().length : 0, out = [];
for (const r of %s) {
  TN.go('#/' + r);
  let v = null;
  for (let i = 0; i < 20; i++) {                     // a page that reads its data first (watch, radio ...) gets up to 10 s
    await new Promise((ok) => setTimeout(ok, 500));
    v = document.getElementById('view');
    if (i >= 4 && v && v.innerText.trim().length >= 15) break;
  }
  out.push([r, (location.hash.split('/')[1] || '').split(/[?/]/)[0], v ? v.innerText.trim().length : -1]);
}
TN.go('#/home');
const faults = self.TNFaults ? TNFaults.list().slice(f0).map((e) => [e.k || e.kind, String(e.m || e.msg || '').slice(0, 160)]) : [];
return {pages: out, empty: out.filter((x) => x[2] < 15).map((x) => x[0]), errs: errs.slice(0, 20), faults: faults.slice(0, 20)};
""" % json.dumps(ROUTES)
# the helper built into the app (HelperRelay.java): Real-Debrid's public clock through it
JS_HELPER = """
await TN.loadScript('helper.js');
const r = await self.TNHelper.fetch('https://api.real-debrid.com/rest/1.0/time', {via: 'helper', timeout: 20000});
return {status: r.status, body: (await r.text()).slice(0, 60), helper: TN.settings.helper ? TN.settings.helper() : ''};
"""
# the service worker of the page (offline copy, Telegram stream proxy /tgstream/) is active inside the app
JS_SW = """
let reg = null;
for (let i = 0; i < 30; i++) {                       // the first start installs it (the whole offline copy): give it time
  reg = navigator.serviceWorker ? await navigator.serviceWorker.getRegistration() : null;
  if (reg && reg.active) break;
  await new Promise((ok) => setTimeout(ok, 1000));
}
return {sw: !!(reg && reg.active), scope: reg ? reg.scope : '', controlled: !!(navigator.serviceWorker && navigator.serviceWorker.controller)};
"""
# a public HLS test stream in the app's player: the picture must move (the WebView's <video> or the app's own player)
JS_PLAY = """
const P = await TN.provider('player');
P.open({url: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_ts/master.m3u8', title: 'CI test stream'});
let best = 0, nat = false;
for (let i = 0; i < 40; i++) {
  await new Promise((ok) => setTimeout(ok, 750));
  for (const v of document.querySelectorAll('video')) best = Math.max(best, v.currentTime || 0);
  try { nat = nat || !!(window.TNNPlay && TNNPlay.state && TNNPlay.state().playing); } catch (e) {}
  if (best > 3 || nat) break;
}
try { P.close ? P.close() : history.back(); } catch (e) {}
return {time: Math.round(best * 10) / 10, native: nat};
"""

# 22/12: what has the focus now, whether it is on screen and marked (outline / shadow / scale), the route and the layout
JS_FOCUS = """
await new Promise((ok) => setTimeout(ok, 700));
const a = document.activeElement, H = document.documentElement;
const out = {hash: location.hash, shell: H.getAttribute('data-shell'), el: '', inView: false, mark: false};
if (!a || a === document.body || a === H) return out;
const r = a.getBoundingClientRect(), cs = getComputedStyle(a);
out.el = a.tagName.toLowerCase() + (a.className && a.className.baseVal === undefined ? '.' + String(a.className).trim().split(/\\s+/).slice(0, 2).join('.') : '') + ' "' + (a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 24) + '"';
out.inView = r.width > 0 && r.height > 0 && r.top >= -2 && r.bottom <= innerHeight + 2 && r.left >= -2 && r.right <= innerWidth + 2;
out.mark = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none' || cs.transform !== 'none';
return out;
"""


def main():
    debug_apk, report = sys.argv[1], sys.argv[2]
    global BUNDLED
    BUNDLED = "--bundled" in sys.argv
    argv = [a for a in sys.argv if a != "--bundled"]
    release_apk = argv[3] if len(argv) > 3 and os.path.exists(argv[3]) else ""
    outdir = os.path.dirname(os.path.abspath(report))
    os.makedirs(outdir, exist_ok=True)
    rep = {"device": {}, "checks": [], "ok": False}

    def check(name, ok, info):
        rep["checks"].append({"name": name, "ok": bool(ok), "info": info})
        print(("PASS " if ok else "FAIL ") + name + ": " + json.dumps(info, ensure_ascii=False)[:600], flush=True)

    def skip(name, info):
        rep["checks"].append({"name": name, "ok": False, "skipped": True, "info": info})
        print("SKIP " + name + " (the emulator itself has no network): " + json.dumps(info, ensure_ascii=False)[:600], flush=True)

    def netcheck(name, run, judge):
        """11.10.0: a check that needs the internet (see net_verdict)."""
        v, info, r = net_verdict(run, judge)
        if v == "skip":
            skip(name, info)
        else:
            check(name, v == "pass", info)
        return r

    try:
        rep["device"] = {k: adb("shell", "getprop", p).strip() for k, p in
                         [("api", "ro.build.version.sdk"), ("abi", "ro.product.cpu.abi"), ("model", "ro.product.model"),
                          ("characteristics", "ro.build.characteristics")]}
        rep["device"]["webview"] = (re.search(r"versionName=(\S+)", adb("shell", "dumpsys", "package", "com.google.android.webview", check=False)) or [None, ""])[1]
        print("device:", rep["device"], flush=True)
        rep["net"] = wait_net(120)                           # 11.10.0: the emulator's own network before the app starts
        print("device network:", rep["net"], flush=True)
        for n in range(3):                                    # a just-booted old image can hang on the first install
            try:
                adb("install", "-r", "-g", debug_apk, timeout=300 if n == 2 else 180)
                break
            except Exception as e:
                if n == 2:
                    raise
                print("install try %d failed: %s" % (n + 1, str(e)[:200]), flush=True)
                adb("wait-for-device", check=False, timeout=120)
                time.sleep(10)
        # a car's system runs the driver as user 10 beside the system's user 0: the app's data is the driver's
        user = (re.search(r"\d+", adb("shell", "am", "get-current-user", check=False)) or ["0"])[0]
        as_user = ["--user", user] if user != "0" else []
        adb("shell", "pm", "clear", *as_user, PKG_DEBUG, check=False)          # every run from a fresh install state
        rep["mode"] = "bundled" if BUNDLED else "live"
        if BUNDLED:
            xml = os.path.join(outdir, "shell.xml")
            with open(xml, "w") as f:
                f.write("<?xml version='1.0' encoding='utf-8' standalone='yes' ?>\n<map>\n    <string name=\"mode\">bundled</string>\n</map>\n")
            adb("push", xml, "/data/local/tmp/tn_shell.xml")
            os.remove(xml)
            adb("shell", "run-as", PKG_DEBUG, *as_user, "mkdir", "-p", "shared_prefs", check=False)
            adb("shell", "run-as", PKG_DEBUG, *as_user, "cp", "/data/local/tmp/tn_shell.xml", "shared_prefs/shell.xml")
        pid = ""
        for _ in range(3):                                    # a just-booted image can drop the first start
            st = adb("shell", "am", "start", "-W", "-n", PKG_DEBUG + "/" + ACT, check=False, timeout=180)
            pid = pid_of(PKG_DEBUG, 45)
            if pid:
                break
            time.sleep(10)
        log = "" if pid else adb("logcat", "-d", "-t", "400", check=False)
        check("app starts (debug build)", bool(pid), {"pid": pid, "am": st.strip()[-300:],
              "log": "\n".join(l for l in log.splitlines() if re.search(r"AndroidRuntime|FATAL|telenova|ActivityManager|ActivityTaskManager", l))[-2500:]})
        if not pid:
            raise RuntimeError("the app did not start")
        page = Page(devtools(pid), pid)
        r = page.js(JS_READY, 90)
        check("page loads in the app", r.get("ready") and r.get("android"), r)
        # 24/12: an old WebView (Chrome 69 on the Android 7 / 9 images: no document-start scripts) gets the app's shell from the
        # page's first plain script (web/theme.js -> TNAndroidJ.boot -> __tnapp/shell.js), before app.js - not after the load.
        # Checked on the built-in copy (web/ of this commit); the live site has it once that web version is published.
        cm = re.search(r"Chrome/(\d+)", str(r.get("ua", "")))
        if BUNDLED and cm and int(cm.group(1)) < 80:
            check("old WebView: the app's shell runs before the page's scripts", r.get("early") and r.get("shell"), {"early": r.get("early"), "ua": r.get("ua")})
        if BUNDLED:
            with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "web", "version.js"), encoding="utf-8") as f:
                want = re.search(r"WEB_VERSION\s*=\s*'([^']+)'", f.read()).group(1)
            check("built-in copy shown (web of this commit)", r.get("web") == want, {"want": want, "got": r.get("web")})
        shot(outdir, "1-home")
        # 11.10.0: the checks below need the internet: netcheck() tells an offline emulator from a failing app
        D = lambda x: x if isinstance(x, dict) else {}
        netcheck("Telegram: diagnose() - browser, clock, network, DCs", lambda: page.js(JS_DIAG, 90),
                 lambda d: not D(d).get("__err") and D(d).get("reason") is None and len(D(d).get("reachable") or []) >= 1)
        netcheck("Telegram: MTProto connect + auth key + server answer", lambda: page.js(JS_MTPROTO, 150),
                 lambda m: bool(D(m).get("connected") and D(m).get("authKey") and ("API_ID_INVALID" in str(D(m).get("answer", "")) or str(D(m).get("answer", "")).startswith("ok:"))))
        netcheck("service worker active", lambda: page.js(JS_SW, 45), lambda sw: bool(D(sw).get("sw")))
        netcheck("built-in helper (Real-Debrid clock through HelperRelay)", lambda: page.js(JS_HELPER, 40),
                 lambda hp: D(hp).get("status") == 200 and str(D(hp).get("body", "")).strip()[:2].isdigit())
        netcheck("player plays a public HLS stream", lambda: page.js(JS_PLAY, 60), lambda pl: (D(pl).get("time") or 0) > 1 or bool(D(pl).get("native")))
        netcheck("every page draws, no new errors", lambda: page.js(JS_ROUTES, 200),
                 lambda rt: not D(rt).get("__err") and not D(rt).get("empty") and not D(rt).get("errs") and not D(rt).get("faults") and bool(D(rt).get("pages")))
        shot(outdir, "1b-after-pages")
        # 12.0: every kind of file in the app's one player (the built-in copy only: the web/ of this commit)
        folder = os.environ.get("TN_SAMPLES", "samples/_samples")
        if BUNDLED and os.path.exists(os.path.join(folder, "index.json")):
            import filetypes
            rep["filetypes"] = filetypes.run(page, adb, folder, check, PKG)
            print("file types, time to the first picture: " + json.dumps(rep["filetypes"]["startMs"]), flush=True)
            shot(outdir, "1c-after-files")
        # 11.16.0: the torrent engine inside the app: its library loads, it starts, and an address nobody has ends by itself
        abi = adb("shell", "getprop", "ro.product.cpu.abi", check=False).strip()
        tor = page.js(JS_TORRENT, 60)
        check("torrent engine: loads and answers", tor.get("v") == 1 and tor.get("error") == "timeout" if abi in ("x86_64", "arm64-v8a", "armeabi-v7a") else True, {"abi": abi, "answer": tor})
        lp = page.js(JS_LOGIN_PAGE, 60)
        check("Telegram: sign-in page draws", lp.get("hash", "").startswith("#/tglogin") and lp.get("len", 0) > 80, lp)
        shot(outdir, "2-tglogin")
        # 22/12: a TV box is driven by its remote only: TV layout, the D-pad moves a visible focus, OK opens, Back returns
        # (the Android TV emulator says "emulator" in ro.build.characteristics: the leanback feature tells)
        rep["device"]["leanback"] = "android.software.leanback" in adb("shell", "pm", "list", "features", check=False)
        if rep["device"]["leanback"] or "tv" in rep["device"].get("characteristics", ""):
            page.js("location.hash = '#/movies'; await new Promise((ok) => setTimeout(ok, 4000)); return 1", 40)
            f0 = page.js(JS_FOCUS, 20)
            check("TV: the page uses its TV layout", f0.get("shell") == "tv", f0)
            seen = []
            for key in ("DPAD_RIGHT", "DPAD_DOWN", "DPAD_DOWN", "DPAD_RIGHT", "DPAD_LEFT"):
                adb("shell", "input", "keyevent", "KEYCODE_" + key)
                seen.append(page.js(JS_FOCUS, 20))
            moved = [x for x in seen if x.get("el")]
            check("TV: the D-pad moves a focus that is on screen and marked",
                  len(set(x.get("el") for x in moved)) >= 2 and all(x.get("inView") and x.get("mark") for x in moved), seen)
            shot(outdir, "2b-tv-focus")
            # OK on a movie card opens its page; Back comes back to the list with the focus on a card again
            cards = page.js("""const c = document.querySelector('#view .card, #view a.tile, #view [data-key]'); if (!c) return {card: false};
                               c.focus(); await new Promise((ok) => setTimeout(ok, 500)); return {card: true, el: document.activeElement === c}""", 20)
            before = page.js(JS_FOCUS, 20)
            adb("shell", "input", "keyevent", "KEYCODE_DPAD_CENTER")
            time.sleep(3)
            after = page.js(JS_FOCUS, 20)
            shot(outdir, "2c-tv-ok")
            adb("shell", "input", "keyevent", "KEYCODE_BACK")
            time.sleep(3)
            back = page.js(JS_FOCUS, 20)
            check("TV: OK opens a movie and Back comes back to the list, focus on screen",
                  bool(cards.get("card")) and after.get("hash") != before.get("hash") and back.get("hash") == before.get("hash")
                  and back.get("inView") and bool(pid_of(PKG_DEBUG, 5)),
                  {"cards": cards, "before": before, "after": after, "back": back})
        # 12.0: outside the app for real - the TV's own Continue watching list / the icon's shortcuts, and a reminder
        sdk = int(adb("shell", "getprop", "ro.build.version.sdk", check=False).strip() or 0)
        kind = page.js("return {t: String((TeleNovaNative.device || {}).type || ''), r: await TeleNovaNative.reminders.state()}", 20)
        if kind.get("t") in ("tv", "phone", "tablet") and sdk >= 26:
            one = "{id: 'movie:603', type: 'movie', title: 'SmokeFilm', sub: '', poster: '', t: %d, d: 8000, at: Date.now(), hash: '#/title/movie/603'}"
            n = page.js("const a = await TeleNovaNative.shelf.set([" + one % 600 + "]), b = await TeleNovaNative.shelf.set([" + one % 900 + "]), c = await TeleNovaNative.shelf.set([]); return {a: a, b: b, c: c}", 40)
            check("Continue watching outside the app: put, changed, taken away", [n.get("a"), n.get("b"), n.get("c")] == [1, 1, 0], {"kind": kind, "answer": n})
        if kind.get("t") in ("phone", "tablet"):
            if sdk >= 33:
                adb("shell", "pm", "grant", PKG_DEBUG, "android.permission.POST_NOTIFICATIONS", check=False)
            n = page.js("return {st: await TeleNovaNative.reminders.state(), n: await TeleNovaNative.reminders.set([{id: 'ep-1-1-1', title: 'SmokeSeries', body: 'S', at: Date.now() + 6000, hash: '#/title/tv/1'}])}", 30)
            seen, end = False, time.time() + 100
            while not seen and time.time() < end:
                time.sleep(4)
                seen = "SmokeSeries" in adb("shell", "dumpsys", "notification", "--noredact", check=False)
            check("a new-episode reminder shows its notification", n.get("n") == 1 and seen, {"answer": n, "seen": seen})
        crash = adb("logcat", "-d", "-b", "crash", check=False)
        check("no crash in logcat", PKG not in crash, crash[-800:])
        if release_apk:
            r2 = subprocess.run(["adb", "install", "-r", release_apk], capture_output=True, text=True, timeout=300)
            ok = r2.returncode == 0
            if ok:
                adb("shell", "am", "start", "-W", "-n", PKG + "/" + ACT, timeout=120)
                ok = bool(pid_of(PKG, 30))
                time.sleep(8)
                shot(outdir, "3-release")
            check("release APK installs and starts", ok, (r2.stdout + r2.stderr)[-300:])
    except Exception as e:
        check("smoke run", False, str(e)[:800])
    # 11.10.0: a check skipped because the emulator had no network does not fail the run (the publish step still wants
    # the Telegram checks really passed on at least one of phone / tablet / TV)
    rep["skipped"] = [c["name"] for c in rep["checks"] if c.get("skipped")]
    rep["ok"] = bool(rep["checks"]) and all(c["ok"] or c.get("skipped") for c in rep["checks"])
    with open(report, "w", encoding="utf-8") as f:
        json.dump(rep, f, ensure_ascii=False, indent=1)
    print("SMOKE " + ("OK" if rep["ok"] else "FAILED") + (" (%d skipped: no network on the emulator)" % len(rep["skipped"]) if rep["skipped"] else ""), flush=True)
    sys.exit(0 if rep["ok"] else 1)


if __name__ == "__main__":
    main()
