# -*- coding: utf-8 -*-
"""V10 release gate: remote / touch / keyboard use of the NATIVE shells (Android, iOS) and of the Kodi windows.

  python src/qa/v10/gate_native_nav.py                                   code checks + the K1 windows on fake Kodi modules
  python src/qa/v10/gate_native_nav.py --serial emulator-5590 [--apk app-debug.apk] [--lang he,en] [--ui v10,old]
                                                                         also drives the DEBUG Android app with adb keys
The device part needs an emulator / device that already runs, the debug build (android/build.ps1 -DebugBuild, its own id)
and the Python module websocket-client. It clears the DEBUG app's data only, uses the bundled page, signs in nowhere.
Exit 1 when a check fails (or when --serial was given and the device could not be driven). Kodi itself is not started."""
import argparse
import contextlib
import http.server
import io
import json
import os
import re
import struct
import subprocess
import sys
import threading
import time
import urllib.request
import xml.etree.ElementTree as ET

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
JAVA = os.path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'io', 'github', 'bennymat93', 'telenova')
NOVA = os.path.join(ROOT, 'src', 'plugin.video.nova')
PKG = 'io.github.bennymat93.telenova.debug'
ROWS = []


def check(area, name, ok, note=''):
    ROWS.append((area, name, 'ok' if ok else 'FAIL', str(note)))
    print('%-4s %-9s %s%s' % ('ok' if ok else 'FAIL', area, name, '' if ok or not note else '  <- ' + str(note)[:230]), flush=True)
    return ok


def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as f:
        return f.read()


# ------------------------------------------------------------------ 1. code of the shells
def shells():
    ns = '{http://schemas.android.com/apk/res/android}'
    m = ET.parse(os.path.join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml')).getroot()
    feat = {f.get(ns + 'name'): f.get(ns + 'required') for f in m.findall('uses-feature')}
    for f in ('android.hardware.touchscreen', 'android.software.leanback', 'android.hardware.camera.any'):
        check('android', 'manifest: %s not required' % f, feat.get(f) == 'false')
    app = m.find('application')
    main = [a for a in app.findall('activity') if a.get(ns + 'name') == '.MainActivity'][0]
    cats = {c.get(ns + 'name').split('.')[-1] for c in main.iter('category')}
    check('android', 'launcher + leanback launcher', {'LAUNCHER', 'LEANBACK_LAUNCHER'} <= cats)
    with open(os.path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'drawable-xhdpi', 'banner.png') if os.path.exists(
            os.path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'drawable-xhdpi', 'banner.png')) else find_banner(), 'rb') as f:
        size = struct.unpack('>II', f.read(24)[16:24])
    check('android', 'TV banner set, 16:9, at least 320x180', app.get(ns + 'banner') and size[0] * 9 == size[1] * 16 and size[0] >= 320, size)
    cc = main.get(ns + 'configChanges') or ''
    check('android', 'Back asks the page first (TNBack)', 'window.TNBack' in read('android', 'app', 'src', 'main', 'java', 'io', 'github', 'bennymat93', 'telenova', 'MainActivity.java'))
    check('android', 'keyboard / remote plugged in does not restart the page', 'keyboard' in cc.split('|') and 'navigation' in cc.split('|'), cc)
    ios = read('ios-app', 'Sources', 'WebViewController.swift')
    check('ios', 'pointer events on iPad (indirect input)', 'UIApplicationSupportsIndirectInputEvents: true' in read('ios-app', 'project.yml'))
    op = read('ios-app', 'Sources', 'OfficialPlayer.swift')
    check('ios', 'hardware keyboard closes the official player (Escape)', 'keyCommands' in op or 'UIKeyCommand' in op or 'pressesBegan' in op)
    s = re.search(r'menuSize: CGFloat = (\d+)', ios)
    check('ios', 'app menu button is a 44 pt target', s and int(s.group(1)) >= 44 or 'menuButton = WideButton(' in ios and 'point(inside' in op, s and s.group(1) + ' pt')
    w = [int(x) for x in re.findall(r'widthAnchor\.constraint\(equalToConstant: (\d+)\)', op)]
    bars = re.search(r'\? (\d+) : 44', op)
    check('ios', 'official player bar buttons are 44 pt targets', all(x >= 44 for x in w) and not (bars and int(bars.group(1)) < 44),
          'width %s, landscape bar %s' % (w, bars and bars.group(1)))


def find_banner():
    res = os.path.join(ROOT, 'android', 'app', 'src', 'main', 'res')
    for d in os.listdir(res):
        if os.path.exists(os.path.join(res, d, 'banner.png')):
            return os.path.join(res, d, 'banner.png')
    raise SystemExit('no banner.png')


# ------------------------------------------------------------------ 2. Kodi windows
def kodi_xml():
    folder = os.path.join(NOVA, 'resources', 'skins', 'Default', '1080i')
    for fn in sorted(os.listdir(folder)):
        root = ET.parse(os.path.join(folder, fn)).getroot()
        par = {c: p for p in root.iter() for c in p}
        foc = [c for c in root.iter('control') if c.get('type') in ('button', 'list', 'panel', 'togglebutton', 'edit')]
        ids = {c.get('id') for c in root.iter('control') if c.get('id')}
        bad = []
        for c in foc:
            horiz = c.findtext('orientation') == 'horizontal'
            # the list moves inside itself along its own axis; a full-width list has nothing beside it
            need = ['onup', 'ondown'] + (['onleft', 'onright'] if c.get('type') != 'list' else [])
            bad += ['%s no %s' % (c.get('id'), n) for n in need if not c.findtext(n)]
            bad += ['%s %s -> %s missing' % (c.get('id'), n, c.findtext(n)) for n in ('onup', 'ondown', 'onleft', 'onright')
                    if (c.findtext(n) or '').isdigit() and c.findtext(n) not in ids]
            h = int(c.findtext('height') or 0)
            if h < 60 and not horiz:
                bad.append('%s height %d' % (c.get('id'), h))
        d = root.findtext('defaultcontrol')
        if d not in ids:
            bad.append('default %s' % d)
        # every control is reached from the default one (title: the buttons' ondown is set by bnwin_title.fill)
        go = {c.get('id'): {c.findtext(n) for n in ('onup', 'ondown', 'onleft', 'onright')} - {None} for c in foc}
        if fn.startswith('bn_title'):
            go['301'] |= {'400', '420'}
        seen, todo = set(), [d]
        while todo:
            x = todo.pop()
            if x in go and x not in seen:
                seen.add(x)
                todo += go[x]
        bad += ['%s not reachable' % x for x in go if x not in seen]
        # geometry: the control named by onleft really sits to the left (right-to-left and mirrored files alike)
        pos = {c.get('id'): xleft(c, par) for c in foc}
        for c in foc:
            a, l, r = c.get('id'), c.findtext('onleft'), c.findtext('onright')
            if l in pos and l != a and pos[l] >= pos[a]:
                bad.append('%s onleft goes right' % a)
            if r in pos and r != a and pos[r] <= pos[a]:
                bad.append('%s onright goes left' % a)
        check('kodi', '%s: directions, default, reach, sides' % fn, not bad, '; '.join(bad))
        closers = [c for c in root.iter('control') if c.get('type') == 'button' and c.get('id') == '900' and int(c.findtext('height') or 0) >= 64]
        if fn.startswith(('bn_title', 'bn_ladder')):    # 11.13.0: the _ltr / _sf twins (English, other skins) were not checked
            check('kodi', '%s: a Back / close control for touch and mouse' % fn, closers, 'none; only Back keys leave the window')


def xleft(c, par):
    x = 0
    while c is not None:
        v = c.findtext('left') if c.tag == 'control' else None
        x += int(v) if v and v.lstrip('-').isdigit() else 0
        c = par.get(c)
    return x


def kodi_windows():
    """the K1 windows on the fakes of t_bnwin_windows.py"""
    sys.path.insert(0, os.path.join(ROOT, 'src', 'qa'))
    sys.dont_write_bytecode = True
    with contextlib.redirect_stdout(io.StringIO()) as out:
        try:
            import t_bnwin_windows as W
        except SystemExit:
            W = None
    if not check('kodi', 't_bnwin_windows.py', W, out.getvalue()):
        return
    import types
    B, H, TT, L = W.B, W.H, W.TT, W.L

    class Ctl(W.Ctl):                                # Kodi: a list that was reset and refilled stands on item 0
        def addItems(self, items):
            W.Ctl.addItems(self, items)
            if self.sel < 0 and self.items:
                self.sel = 0

    def win(cls, name, args):
        w = cls(name + '.xml', NOVA, 'Default', '1080i', route=name, args=args)
        w.getControl = lambda cid: w.ctls.setdefault(cid, Ctl(cid))
        return w
    W.LANG[0] = 'he'
    for aid in (9, 10, 92):
        w = win(H.Home, 'bn_home', {})
        w.onInit()
        w.onAction(types.SimpleNamespace(getId=lambda: aid))
        check('kodi', 'action %d closes a BN window' % aid, w.closed)
    for lang in ('he', 'en'):
        W.LANG[0] = lang
        B._FOCUS.clear()
        l = win(L.Ladder, 'bn_ladder', {'m': 'movie', 'id': '603', 'q': 'The Matrix 1999'})
        l.onInit()
        b = win(L.Ladder, 'bn_ladder', {'m': 'movie', 'id': '603', 'q': 'x'})
        b.onInit()
        b.onClick(B.BACK_BUTTON)
        check('kodi', 'ladder (%s): the Back button closes the window' % lang, b.closed)
        _i, li = l.picked(L.CHIPS)
        check('kodi', 'ladder (%s): Up lands on the chip in use ("All")' % lang, li and li.getProperty('chip') == 'all', li and li.getProperty('chip'))
        i = [c.getProperty('chip') for c in l.ctls[L.CHIPS].items].index('1080')
        l.ctls[L.CHIPS].sel = i
        l.onClick(L.CHIPS)
        _i, li = l.picked(L.CHIPS)
        check('kodi', 'ladder (%s): the focus stays on the pressed chip' % lang, li and li.getProperty('chip') == '1080', li and li.getProperty('chip'))
    # a better link arrives while the viewer stands on a row
    l.chip = 'all'
    l.render()
    l.ctls[L.ROWS].sel = 1
    was = l.ctls[L.ROWS].items[1].getProperty('file')
    old = l.rows
    first = dict(old[0], file='http://t/new')
    l.rows = [first] + old
    l.render()
    now = l.ctls[L.ROWS].items[l.ctls[L.ROWS].sel].getProperty('file')
    check('kodi', 'ladder: late links do not change the row under the focus', now == was, '%s -> %s' % (was, now))
    # Home: the rails load late
    W.LANG[0] = 'en'
    keep, B.run_bg = B.run_bg, lambda fn, *a: None
    try:
        h = win(H.Home, 'bn_home', {})
        h.onInit()
        h.ctls[610].sel = 1
        h.fill_rails()
        check('kodi', 'home: a rail that loads late keeps the place', h.ctls[610].sel == 1, 'item 1 -> %s' % h.ctls[610].sel)
    finally:
        B.run_bg = keep
    check('kodi', 'context key does something on Home and on a ladder row', H.Home.menu is not B.BNWindow.menu and L.Ladder.menu is not B.BNWindow.menu,
          'BNWindow.menu is empty there')


def kodi_dialogs():
    src = {'weblink.py': read('src', 'plugin.video.nova', 'resources', 'lib', 'weblink.py'),
           'router.py': read('src', 'plugin.video.telescope', 'resources', 'lib', 'router.py')}
    body = src['weblink.py'].split('class Win(', 1)[1]
    act = re.search(r'def onAction\(self, action\):\n(.*?)\n\n', body, re.S).group(1)
    check('kodi', 'weblink QR window stays open when a mouse moves (action 107)', 'getId' in act, act.strip())
    qr = src['router.py'].split('class QRWindow(', 1)[1].split('\nQR_LOGIN_WAIT', 1)[0]
    check('kodi', 'Telegram QR window has a close button (touch / mouse)', 'ControlButton' in qr)


# ------------------------------------------------------------------ 3. the Android app, driven with adb
FOCUS = ("(()=>{const a=document.activeElement,r=a.getBoundingClientRect();return JSON.stringify({tag:a.tagName,cls:String(a.className),"
         "txt:(a.getAttribute('aria-label')||a.textContent||'').trim().slice(0,40),hash:location.hash,x:r.left,y:r.top,r:r.right,b:r.bottom,"
         "W:innerWidth,H:innerHeight})})()")


class Device(object):
    def __init__(self, serial):
        self.serial, self.n, self.w = serial, 0, None
        self.adb_exe = os.path.join(os.environ.get('ANDROID_HOME') or os.path.expandvars(r'%LOCALAPPDATA%\Android\Sdk'), 'platform-tools', 'adb.exe')

    def adb(self, *a, **k):
        return subprocess.run([self.adb_exe, '-s', self.serial] + list(a), capture_output=True, timeout=k.get('timeout', 60)).stdout.decode('utf-8', 'replace')

    def sh(self, c):
        return self.adb('shell', c)

    def key(self, *ks):
        for k in ks:
            self.sh('input keyevent ' + k)
            time.sleep(0.5)

    def start(self):
        self.sh('am force-stop ' + PKG)
        self.sh('pm clear ' + PKG)
        self.sh("run-as %s sh -c 'mkdir -p shared_prefs; echo \"<map><string name=\\\"mode\\\">bundled</string></map>\" > shared_prefs/shell.xml'" % PKG)
        self.sh('am start -W -n %s/io.github.bennymat93.telenova.MainActivity' % PKG)
        self.connect()

    def connect(self):
        import websocket
        for _ in range(40):
            time.sleep(1.5)
            try:
                pid = self.sh('pidof ' + PKG).strip()
                self.adb('forward', 'tcp:9556', 'localabstract:webview_devtools_remote_' + pid)
                pages = json.load(urllib.request.urlopen('http://127.0.0.1:9556/json', timeout=10))
                u = [p for p in pages if '/TeleNova/web' in p['url']][0]
                self.w = websocket.create_connection(u['webSocketDebuggerUrl'], timeout=40, suppress_origin=True)
                if self.js("!!(window.TN&&TN.provider&&document.querySelector('#view *'))"):
                    return
            except Exception:                        # the page is still starting
                continue
        raise RuntimeError('the page of the app did not answer')

    def js(self, e):
        self.n += 1
        self.w.send(json.dumps({'id': self.n, 'method': 'Runtime.evaluate', 'params': {'expression': e, 'returnByValue': True, 'awaitPromise': True, 'userGesture': True}}))   # Back skips history entries made without a gesture
        while True:
            r = json.loads(self.w.recv())
            if r.get('id') == self.n:
                return (r.get('result') or {}).get('result', {}).get('value')

    def focus(self):
        return json.loads(self.js(FOCUS))

    def go(self, h):
        self.js("location.hash='%s';1" % h)
        time.sleep(3.5)

    def top(self):
        return PKG in self.sh('dumpsys activity activities | grep -m1 topResumed')


def seen(f):
    return f['tag'] != 'BODY' and f['x'] >= -2 and f['y'] >= -2 and f['r'] <= f['W'] + 2 and f['b'] <= f['H'] + 2


def sid(f):
    return '%s %s' % (f['cls'][:24], f['txt'])


def drive(d, ui, lang):
    A = '%s/%s' % (ui, lang)
    d.start()
    d.js("localStorage.setItem('bn_cfg',JSON.stringify({lang:'%s'}));localStorage.setItem('bn_ui_v10','%s');location.reload();1" % (lang, '1' if ui == 'v10' else '0'))
    time.sleep(3)
    d.connect()
    time.sleep(4)
    st = json.loads(d.js("JSON.stringify([document.documentElement.dataset.shell,document.documentElement.dataset.ui||'',document.documentElement.dir,navigator.userAgent.includes('Android TV')])"))
    check(A, 'TV class: TV shell, language direction, interface', st[0] == 'tv' and st[3] and st[2] == ('rtl' if lang == 'he' else 'ltr')
          and (st[1] == 'v10') == (ui == 'v10'), st)
    d.js("TN.confirm('?');1")
    time.sleep(1)
    d.key('BACK')
    time.sleep(1)
    check(A, 'Home, nothing behind: Back closes a confirmation instead of asking to exit', d.js("document.getElementById('pop').hidden"), 'still open')
    d.js("(document.querySelector('#pop button:last-child')||{click(){}}).click();document.getElementById('pop').click();1")
    for h in ('', '#/live', '#/movies', '#/hub', '#/settings', '#/telegram', '#/users'):
        d.go(h)
        bad, ids = [], set()
        for k in ('DPAD_DOWN', 'DPAD_DOWN', 'DPAD_LEFT', 'DPAD_RIGHT', 'DPAD_UP'):
            d.key(k)
            f = d.focus()
            ids.add(sid(f) + str(int(f['x'])) + ',' + str(int(f['y'])))
            if not seen(f):
                bad.append('%s: %s %s' % (k, f['tag'], sid(f)))
        check(A, 'D-pad on %s: focus exists, moves, is on the screen' % (h or 'home'), not bad and len(ids) > 1, '; '.join(bad) or ids)
    # media keys
    d.js("window.__k=[];addEventListener('keydown',e=>__k.push(e.key),true);1")
    d.key('MEDIA_PLAY_PAUSE', 'MEDIA_FAST_FORWARD', 'MEDIA_REWIND', 'MEDIA_STOP', 'CHANNEL_UP', 'CHANNEL_DOWN')
    got = d.js('__k.join()') or ''
    check(A, 'media and channel keys reach the page', got == 'MediaPlayPause,MediaFastForward,MediaRewind,MediaStop,ChannelUp,ChannelDown', got)
    # Back closes what is on top, and only that
    d.go('#/movies')
    d.go('#/settings')
    d.js("TN.confirm('?');1")
    time.sleep(1)
    d.key('BACK')
    time.sleep(1.5)
    check(A, 'Back on a confirmation closes it and stays on the page', d.js("document.getElementById('pop').hidden") and d.focus()['hash'] == '#/settings', d.focus()['hash'])
    d.go('#/users')
    d.js("[...document.querySelectorAll('#view button')].find(b=>/PIN|קוד/.test(b.textContent)).click();1")
    time.sleep(1)
    opened = d.js("!!document.querySelector('.pinpad-wrap')")
    d.key('BACK')
    time.sleep(1.5)
    pin = d.js("!!document.querySelector('.pinpad-wrap')")
    check(A, 'Back on the PIN pad closes it and stays on the page', opened and not pin and d.focus()['hash'] == '#/users',
          'opened %s, still open %s, page %s' % (opened, pin, d.focus()['hash']))
    d.js("(document.querySelector('.pinpad-wrap .pinacts button')||{click(){}}).click();1")
    d.go('#/hub')
    d.js("(()=>{const i=[...document.querySelectorAll('#view input,#q')].find(e=>e.offsetParent&&/^(text|search)$/.test(e.type));if(i)i.focus()})();1")
    time.sleep(1.5)
    osk = d.js("document.documentElement.classList.contains('osk_on')")
    d.key('BACK')
    time.sleep(1.5)
    check(A, 'Back on the on-screen keyboard closes it and stays in Search', osk and d.focus()['hash'] == '#/hub'
          and not d.js("document.documentElement.classList.contains('osk_on')"), 'opened %s, page %s' % (osk, d.focus()['hash']))
    # going down the Live page must reach the channels: a field on the way must not open the keyboard by itself
    d.go('#/live')
    for _ in range(4):
        d.key('DPAD_DOWN')
    f = d.focus()
    check(A, 'Live: Down reaches the channels, no keyboard opens on the way', not d.js("document.documentElement.classList.contains('osk_on')")
          and 'osk' not in f['cls'], sid(f))
    # the native menu gives the focus back
    d.go('#/users')
    d.key('DPAD_DOWN', 'DPAD_DOWN')
    was = d.focus()
    d.key('MENU')
    time.sleep(0.8)
    d.key('BACK')
    time.sleep(1.2)
    now = d.focus()
    check(A, 'the app menu (Menu key) gives the focus back where it was', sid(was) == sid(now), '%s -> %s' % (sid(was), sid(now)))
    d.js('TNShell.files();1')
    time.sleep(2)
    d.key('BACK')
    time.sleep(1.5)
    now = d.focus()
    check(A, 'the Files screen gives the focus back where it was', sid(was) == sid(now), '%s -> %s' % (sid(was), sid(now)))
    # the player: a file made in the page, no network
    d.js("""(()=>{const n=8000*60,b=new DataView(new ArrayBuffer(44+n)),s=(o,t)=>[...t].forEach((c,i)=>b.setUint8(o+i,c.charCodeAt(0)));
      s(0,'RIFF');b.setUint32(4,36+n,true);s(8,'WAVEfmt ');b.setUint32(16,16,true);b.setUint16(20,1,true);b.setUint16(22,1,true);b.setUint32(24,8000,true);
      b.setUint32(28,8000,true);b.setUint16(32,1,true);b.setUint16(34,8,true);s(36,'data');b.setUint32(40,n,true);for(let i=0;i<n;i++)b.setUint8(44+i,128);
      const u=URL.createObjectURL(new Blob([b.buffer],{type:'audio/wav'}));TN.provider('player').then(p=>{p.open({url:u,mime:'audio/wav',title:'Sample',resumeKey:'movie:1'})})})();1""")
    time.sleep(6)
    V = "(()=>{const v=document.querySelector('.pl-root video');return v?JSON.stringify([v.paused,v.currentTime]):'[null,-1]'})()"
    a = json.loads(d.js(V))
    d.key('MEDIA_PLAY_PAUSE')
    b = json.loads(d.js(V))
    d.key('MEDIA_FAST_FORWARD')
    c = json.loads(d.js(V))
    check(A, 'player: play/pause and fast-forward keys', a[0] is False and b[0] is True and c[1] > b[1] + 5, (a, b, c))
    d.key('DPAD_UP')
    over = d.js("""(()=>{const b=[...document.querySelectorAll('.pl-root .pl-row .pl-btn')].filter(e=>e.offsetParent).map(e=>[e.className.replace('pl-btn ',''),e.getBoundingClientRect()]).filter(x=>x[1].width);
      const o=[];b.forEach((p,i)=>b.slice(i+1).forEach(q=>{const w=Math.min(p[1].right,q[1].right)-Math.max(p[1].left,q[1].left),h=Math.min(p[1].bottom,q[1].bottom)-Math.max(p[1].top,q[1].top);if(w>4&&h>4)o.push(p[0]+' over '+q[0]+' '+Math.round(w)+'px')}));return o.join('; ')+(b.length?'':'no buttons')})()""")
    check(A, 'player: the buttons do not cover each other at the TV size (960x540)', not over, over)
    d.js("document.querySelector('.pl-gear').click();1")
    time.sleep(1)
    d.key('DPAD_DOWN')
    inp = d.js("!!document.activeElement.closest('.pl-panel,[class*=pl-menu],[role=menu],[role=dialog]')&&document.activeElement.tagName!='BODY'")
    d.key('BACK')
    time.sleep(0.8)
    one = d.js("!!document.querySelector('.pl-root')")
    d.key('BACK')
    time.sleep(1.2)
    two = d.js("!!document.querySelector('.pl-root')")
    check(A, 'player: menu by D-pad; Back closes the menu, then the player', inp and one and not two, (inp, one, two))


def native_player(d):
    """Media3 under the page: needs --media <file the device can play>"""
    data = open(MEDIA, 'rb').read()

    class S(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            m = re.match(r'bytes=(\d+)-', self.headers.get('Range') or '')
            a = int(m.group(1)) if m else 0
            self.send_response(206 if m else 200)
            self.send_header('Content-Length', str(len(data) - a))
            if m:
                self.send_header('Content-Range', 'bytes %d-%d/%d' % (a, len(data) - 1, len(data)))
            self.end_headers()
            with contextlib.suppress(OSError):
                self.wfile.write(data[a:])
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), S)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    d.adb('reverse', 'tcp:8798', 'tcp:%d' % srv.server_port)
    d.js("window.__e=[];addEventListener('tn-nplayer',e=>__e.push(e.detail.state||e.detail.ev));TeleNovaNative.player.open({url:'http://127.0.0.1:8798/t'}).then(r=>window.__id=r.id)")
    time.sleep(8)
    d.js("window.__n=[];addEventListener('keydown',e=>__n.push(e.key),true);1")
    d.key('DPAD_DOWN', 'MEDIA_PLAY_PAUSE')
    check('android', 'native picture (Media3) plays; the keys still reach the page', 'firstframe' in d.js('__e.join()') and d.js('__n.join()') == 'ArrowDown,MediaPlayPause',
          d.js("[...new Set(__e)].join()+' keys '+__n.join()"))
    d.js("TeleNovaNative.player.cmd(__id,'close');1")


def main():
    global MEDIA
    ap = argparse.ArgumentParser()
    ap.add_argument('--serial')
    ap.add_argument('--apk')
    ap.add_argument('--media', help='a short video file for the native player check')
    ap.add_argument('--lang', default='he,en')
    ap.add_argument('--ui', default='v10,old')
    o = ap.parse_args()
    MEDIA = o.media
    sys.stdout.reconfigure(encoding='utf-8')
    shells()
    kodi_xml()
    kodi_windows()
    kodi_dialogs()
    if o.serial:
        try:
            d = Device(o.serial)
            if o.apk:
                out = d.adb('install', '-r', '-g', o.apk, timeout=300)
                check('android', 'debug APK installs', 'Success' in out, out)
            for ui in o.ui.split(','):
                for lang in (o.lang.split(',') if ui == 'v10' else o.lang.split(',')[:1]):
                    drive(d, ui, lang)
            if MEDIA:
                native_player(d)
        except Exception as e:
            check('android', 'device run', False, '%s: %s' % (type(e).__name__, e))
    n = [r for r in ROWS if r[2] == 'FAIL']
    print('\n%-10s %5s %5s' % ('area', 'ok', 'FAIL'))
    for a in dict.fromkeys(r[0] for r in ROWS):
        print('%-10s %5d %5d' % (a, sum(r[0] == a and r[2] == 'ok' for r in ROWS), sum(r[0] == a and r[2] == 'FAIL' for r in ROWS)))
    if not o.serial:
        print('SKIPPED: the Android app was not driven (no --serial)')
    print('GATE ' + ('FAIL (%d)' % len(n) if n else 'OK'))
    sys.exit(1 if n else 0)


if __name__ == '__main__':
    main()
