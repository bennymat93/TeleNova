"""Emulator smoke test of the Android app, with a REAL Telegram connection check (no account, no phone number).

    python android/ci/smoke.py <debug.apk> <report.json> [<release.apk>]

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
"""
import json, os, re, subprocess, sys, time, urllib.request

import websocket  # pip install websocket-client

PKG_DEBUG = "io.github.bennymat93.telenova.debug"
PKG = "io.github.bennymat93.telenova"
ACT = "io.github.bennymat93.telenova.MainActivity"
PORT = 9222


def adb(*a, check=True, timeout=120):
    r = subprocess.run(["adb"] + list(a), capture_output=True, text=True, timeout=timeout)
    if check and r.returncode != 0:
        raise RuntimeError("adb %s: %s %s" % (" ".join(a), r.stdout[-400:], r.stderr[-400:]))
    return r.stdout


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
    def __init__(self, url):
        self.ws = websocket.create_connection(url, timeout=150, suppress_origin=True)
        self.n = 0

    def js(self, expr, timeout=120):
        """Evaluates an async expression in the page and returns its JSON value."""
        self.n += 1
        body = "(async()=>{try{return JSON.stringify(await (async()=>{%s})())}catch(e){return JSON.stringify({__err:String(e&&e.message||e)})}})()" % expr
        self.ws.send(json.dumps({"id": self.n, "method": "Runtime.evaluate",
                                 "params": {"expression": body, "awaitPromise": True, "returnByValue": True, "timeout": timeout * 1000}}))
        end = time.time() + timeout + 10
        while time.time() < end:
            msg = json.loads(self.ws.recv())
            if msg.get("id") == self.n:
                res = msg.get("result", {}).get("result", {})
                if "value" not in res:
                    return {"__err": json.dumps(msg)[:400]}
                return json.loads(res["value"]) if res["value"] is not None else None
        return {"__err": "timeout"}


# --- the checks run inside the page ---------------------------------------------------------------------------------
JS_READY = """
for (let i = 0; i < 120; i++) { if (window.TN && TN.tg && document.body && document.body.innerText.length > 20) break; await new Promise(r => setTimeout(r, 500)); }
return {ready: !!(window.TN && TN.tg), web: self.WEB_VERSION || '', android: window.TeleNovaAndroid === true,
        native: !!window.TeleNovaNative, shell: !!(window.TNShell && TNShell.android), ua: navigator.userAgent,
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


def main():
    debug_apk, report = sys.argv[1], sys.argv[2]
    release_apk = sys.argv[3] if len(sys.argv) > 3 and os.path.exists(sys.argv[3]) else ""
    outdir = os.path.dirname(os.path.abspath(report))
    os.makedirs(outdir, exist_ok=True)
    rep = {"device": {}, "checks": [], "ok": False}

    def check(name, ok, info):
        rep["checks"].append({"name": name, "ok": bool(ok), "info": info})
        print(("PASS " if ok else "FAIL ") + name + ": " + json.dumps(info, ensure_ascii=False)[:600], flush=True)

    try:
        rep["device"] = {k: adb("shell", "getprop", p).strip() for k, p in
                         [("api", "ro.build.version.sdk"), ("abi", "ro.product.cpu.abi"), ("model", "ro.product.model"),
                          ("characteristics", "ro.build.characteristics")]}
        rep["device"]["webview"] = (re.search(r"versionName=(\S+)", adb("shell", "dumpsys", "package", "com.google.android.webview", check=False)) or [None, ""])[1]
        print("device:", rep["device"], flush=True)
        adb("install", "-r", "-g", debug_apk, timeout=300)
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
        page = Page(devtools(pid))
        r = page.js(JS_READY, 90)
        for _ in range(3):                                    # the live site can replace the built-in copy meanwhile
            if not (isinstance(r, dict) and "context" in str(r.get("__err", ""))):
                break
            time.sleep(5)
            page = Page(devtools(pid))
            r = page.js(JS_READY, 90)
        check("page loads in the app", r.get("ready") and r.get("android"), r)
        shot(outdir, "1-home")
        d = page.js(JS_DIAG, 90)
        check("Telegram: diagnose() - browser, clock, network, DCs", not d.get("__err") and d.get("reason") is None and len(d.get("reachable") or []) >= 1, d)
        m = page.js(JS_MTPROTO, 150)
        ans = str(m.get("answer", ""))
        check("Telegram: MTProto connect + auth key + server answer", m.get("connected") and m.get("authKey") and ("API_ID_INVALID" in ans or ans.startswith("ok:")), m)
        lp = page.js(JS_LOGIN_PAGE, 60)
        check("Telegram: sign-in page draws", lp.get("hash", "").startswith("#/tglogin") and lp.get("len", 0) > 80, lp)
        shot(outdir, "2-tglogin")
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
    rep["ok"] = bool(rep["checks"]) and all(c["ok"] for c in rep["checks"])
    with open(report, "w", encoding="utf-8") as f:
        json.dump(rep, f, ensure_ascii=False, indent=1)
    print("SMOKE " + ("OK" if rep["ok"] else "FAILED"), flush=True)
    sys.exit(0 if rep["ok"] else 1)


if __name__ == "__main__":
    main()
