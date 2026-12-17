# -*- coding: utf-8 -*-
"""11.13.0 (QA round 17): the TeleNova wizard when the build download breaks off.
Runs plugin.program.novawizard/default.py outside Kodi (stub Kodi modules, a temporary Kodi home, no network):
  1. a part that cannot be read (no internet / server gone) ends with the wizard's own "cannot reach the build
     server" message in the viewer's language - it used to be "Error: <urlopen error ...>";
  2. nothing is left behind and Kodi is not touched (no novatv_build.txt, no stage / back folders, no zip in temp);
  3. a dropped connection (fewer bytes than Content-Length) is a network error too (ConnectionError).
Run: python src/qa/t_wizard_1113.py"""
import io
import json
import os
import pathlib
import shutil
import sys
import tempfile
import time
import types

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
WIZ_DIR = os.path.normpath(os.path.join(HERE, '..', 'plugin.program.novawizard'))
WIZ = os.path.join(WIZ_DIR, 'default.py')
sys.path.insert(0, WIZ_DIR)
bad = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


def run(lang, parts, choice=0):
    root = tempfile.mkdtemp(prefix='wiz1113_')
    home = os.path.join(root, 'home')
    for d in ('addons', 'userdata/Database', 'temp'):
        os.makedirs(os.path.join(home, d))
    info = {'version': '11.13.0', 'size': 1000, 'kodi_min': 21, 'parts': parts, 'url': parts[0]}
    info_path = os.path.join(root, 'build.json')
    with open(info_path, 'w') as f:
        json.dump(info, f)
    msgs = []

    class Dialog(object):
        def ok(self, *a):
            msgs.append(' '.join(str(x) for x in a))

        def select(self, *a, **k):
            return choice

        def yesno(self, *a, **k):
            return False

    class Progress(object):
        def create(self, *a):
            pass

        def update(self, *a):
            pass

        def iscanceled(self):
            return False

        def close(self):
            pass

    class Addon(object):
        def getAddonInfo(self, k):
            return 'plugin.program.novawizard'

    sys.modules['xbmc'] = types.SimpleNamespace(
        getInfoLabel=lambda k: '21.2 (21.2.0) Git:x', getLanguage=lambda *a: lang, ISO_639_1=0, LOGWARNING=2,
        log=lambda m, l=0: msgs.append('LOG ' + m), getCondVisibility=lambda c: c == 'System.Platform.Linux',
        executebuiltin=lambda *a: None)
    sys.modules['xbmcaddon'] = types.SimpleNamespace(Addon=Addon)
    sys.modules['xbmcgui'] = types.SimpleNamespace(Dialog=Dialog, DialogProgress=Progress)
    sys.modules['xbmcvfs'] = types.SimpleNamespace(
        translatePath=lambda p: os.path.join(home, '' if p == 'special://home/' else 'temp') + os.sep)
    src = io.open(WIZ, encoding='utf-8').read()
    src = src.replace("'https://bennymat93.github.io/TeleNova/build.json'", repr(pathlib.Path(info_path).as_uri()))
    exits, sleep = [], time.sleep
    real_exit = os._exit
    os._exit = lambda code: (_ for _ in ()).throw(SystemExit(code))
    time.sleep = lambda s: None             # the four download tries wait 1-3 s each: not in a test
    g = {'__name__': '__main__'}
    try:
        exec(compile(src, WIZ, 'exec'), g)
    except SystemExit as e:
        exits.append(e.code)
    finally:
        os._exit = real_exit
        time.sleep = sleep
    left = [p for p in ('nova_stage', 'nova_back', 'userdata/novatv_build.txt', 'temp/novatv_build.zip')
            if os.path.exists(os.path.join(home, p))]
    shutil.rmtree(root, ignore_errors=True)
    return msgs, exits, left, g


missing = pathlib.Path(os.path.join(tempfile.gettempdir(), 'no_such_dir_1113', 'TeleNova.zip.part1')).as_uri()
for lang, want in (('en', 'Cannot reach the build server'), ('he', u'אין חיבור לשרת הבילד'), ('ru', u'Нет связи с сервером сборки')):
    msgs, exits, left, g = run(lang, [missing])
    oks = [m for m in msgs if not m.startswith('LOG ')]
    check(len(oks) == 1 and want in oks[0], '%s: an unreadable build part says "%s": %r' % (lang, want, oks))
    check(not any('Error:' in m for m in oks), '%s: no bare "Error: ..." box' % lang)
    check(not exits, '%s: Kodi is not closed when nothing was installed' % lang)
    check(not left, '%s: nothing left behind: %r' % (lang, left))

# 3. a part that ends early (fewer bytes than its Content-Length) is a lost connection = a network error
msgs, exits, left, g = run('en', [missing])
check(issubclass(ConnectionError, OSError), 'ConnectionError is still an OSError (the ENOSPC test reads errno only)')
src = io.open(WIZ, encoding='utf-8').read()
check("raise ConnectionError('connection lost')" in src, 'a short read raises ConnectionError (caught as a network error)')


class Short(object):
    """an answer that promises 10 bytes and ends after 4"""
    status = 200
    headers = {'Content-Length': '10'}

    def __init__(self):
        self.sent = False

    def read(self, n):
        if self.sent:
            return b''
        self.sent = True
        return b'abcd'


class PD(object):
    def update(self, *a):
        pass

    def iscanceled(self):
        return False


urlopen = g['urllib'].request.urlopen
g['urllib'].request.urlopen = lambda *a, **k: Short()
sleep, time.sleep = time.sleep, lambda s: None
try:
    tmp = tempfile.mktemp(suffix='.zip')
    try:
        g['download']({'size': 10, 'parts': ['http://example.invalid/p1']}, tmp, PD())
        err = None
    except Exception as e:
        err = e
    check(isinstance(err, ConnectionError), 'download(): a part that stays short after 4 tries raises ConnectionError: %r' % (err,))
finally:
    g['urllib'].request.urlopen = urlopen
    time.sleep = sleep
    try:
        os.remove(tmp)
    except OSError:
        pass

if bad:
    print('%d failed' % len(bad))
    sys.exit(1)
print('t_wizard_1113 OK')
