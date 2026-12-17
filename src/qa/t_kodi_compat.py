# -*- coding: utf-8 -*-
"""V10: nothing in the build may break a Kodi it is installed on.   python src/qa/t_kodi_compat.py [staged-build-dir]

tools/package.py runs it on the staged build and refuses to package when it fails. No Kodi, no network: the wizard runs
with stub Kodi modules against a small build served from 127.0.0.1.
"""
import ast
import contextlib
import glob
import hashlib
import http.server
import io
import json
import os
import re
import shutil
import sqlite3
import sys
import tempfile
import threading
import time
import types
import xml.etree.ElementTree as ET
import zipfile

SRC = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WIZ = os.path.join(SRC, 'plugin.program.novawizard')
LIB = os.path.join(SRC, 'plugin.video.nova', 'resources', 'lib')
sys.path[:0] = [WIZ, LIB]
sys.dont_write_bytecode = True
FAILED = []
COUNT = [0]


def check(ok, name):
    COUNT[0] += 1
    if not ok:
        FAILED.append(name)
        print('FAIL', name)


def text(*rel):
    with open(os.path.join(*rel), encoding='utf-8', errors='replace') as f:
        return f.read()


# ------------------------------------------------------------------ 1. source rules
GONE = {'cgi', 'imp', 'distutils', 'asyncore', 'asynchat', 'smtpd', 'telnetlib', 'pipes', 'crypt', 'imghdr', 'sndhdr', 'uu',
        'xdrlib', 'nntplib', 'audioop', 'aifc', 'sunau', 'chunk', 'cgitb', 'mailcap', 'msilib', 'nis', 'ossaudiodev', 'spwd', 'lib2to3'}


def python_problems(path):
    """Python 3.8 syntax (Kodi 19 - 21) and nothing that Python 3.13 / 3.14 (Kodi 22) removed"""
    s = text(path)
    try:
        tree = ast.parse(s, path, feature_version=(3, 8))
    except SyntaxError as e:
        return ['syntax: %s' % e]
    out, guarded = [], set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Try):            # an import inside try / except is a fallback, not a requirement
            guarded |= {id(x) for b in node.body for x in ast.walk(b)}
    for node in ast.walk(tree):
        if id(node) in guarded:
            continue
        mods = [a.name for a in node.names] if isinstance(node, ast.Import) else \
            [node.module or ''] if isinstance(node, ast.ImportFrom) and not node.level else []
        out += ['import %s' % m for m in mods if m.split('.')[0] in GONE]
        if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and \
                (node.value.id, node.attr) in (('pkgutil', 'find_loader'), ('pkgutil', 'get_loader'), ('ast', 'Num'), ('ast', 'Str'), ('ssl', 'wrap_socket')):
            out.append('%s.%s' % (node.value.id, node.attr))
    return out


def source_rules():
    for aid in ('plugin.video.nova', 'plugin.video.telescope', 'plugin.program.novawizard', 'script.telenova.oldkodi'):
        for p in glob.glob(os.path.join(SRC, aid, '**', '*.py'), recursive=True):
            bad = python_problems(p)
            check(not bad, '%s: %s' % (os.path.relpath(p, SRC), bad))
        for p in glob.glob(os.path.join(SRC, aid, '**', '*.xml'), recursive=True):
            try:
                ET.parse(p)
                ok = True
            except ET.ParseError:
                ok = False
            check(ok, 'valid XML: ' + os.path.relpath(p, SRC))
    need = lambda aid: ET.parse(os.path.join(SRC, aid, 'addon.xml')).find("requires/import[@addon='xbmc.python']").get('version')
    check(need('plugin.video.nova') == need('plugin.video.telescope') == '3.0.0', 'Kodi 19 gets TeleNova and Telescope, always the same version')
    for p in glob.glob(os.path.join(SRC, 'plugin.video.nova', '**', '*.py'), recursive=True):
        if os.path.basename(p) != 'kodi19.py':
            bad = re.findall(r"\b(?:li|item)\.get(?:Video|Music)InfoTag|\.getUniqueID\(|xbmc\.Actor|(?:Video|Music)InfoTag\(\)\.set\w+", text(p))
            check(not bad, 'Kodi 19: %s must use kodi19.py for %s' % (os.path.relpath(p, SRC), bad))
    check(need('plugin.program.novawizard') == '3.0.0', 'the wizard runs on Kodi 19 as well, to say what to do')
    check(need('script.telenova.oldkodi') == '2.25.0', 'the notice installs on Kodi 17 and 18')
    dirs = [(d.get('minversion'), d.get('maxversion'), 'repo/old/' in d.find('info').text)
            for d in ET.parse(os.path.join(SRC, 'repository.telenova', 'addon.xml')).iter('dir')]
    check(dirs == [('19.0.0', None, False), (None, '18.9.9', True)], 'repository: add-ons from Kodi 19, only the notice below')
    notice = text(SRC, 'script.telenova.oldkodi', 'default.py')
    check(not re.search(r"\bf'|nonlocal|print |yield from|->", notice), 'the notice has no Python 3 only syntax')
    check(all("'%s': u'" % x in notice for x in ('he', 'en', 'ru')), 'the notice speaks he / en / ru')
    shown = []
    sys.modules['xbmc'] = types.SimpleNamespace(getLanguage=lambda *a: 'ru', ISO_639_1=0)
    sys.modules['xbmcgui'] = types.SimpleNamespace(Dialog=lambda: types.SimpleNamespace(ok=lambda *a: shown.append(a)))
    exec(compile(notice, 'notice', 'exec'), {'__name__': 'x'})
    check(len(shown) == 1 and 'Kodi 21' in shown[0][1], 'the notice shows one message')
    sys.path.insert(0, os.path.join(SRC, 'tools'))
    import package
    with tempfile.TemporaryDirectory() as d:
        package.old_kodi(d)
        z = zipfile.ZipFile(os.path.join(d, 'script.telenova.oldkodi', 'script.telenova.oldkodi-1.0.0.zip'))
        check('script.telenova.oldkodi/default.py' in z.namelist() and
              ET.parse(os.path.join(d, 'addons.xml')).find('addon').get('id') == 'script.telenova.oldkodi' and
              text(d, 'addons.xml.md5') == hashlib.md5(text(d, 'addons.xml').encode('utf-8')).hexdigest(), 'repo/old is complete')
        z.close()


def helpers():
    import binfix
    import depov
    fits, arch = binfix.platform_fits, binfix.process_arch
    check(fits('windows-x86_64', 'windows', 'x86_64') and not fits('windows-x86_64', 'windows', 'i686'), '32-bit Kodi: no 64-bit DLL')
    check(not fits('windows-x86_64', 'windowsstore', 'x86_64') and fits('windowsstore-x86_64', 'windowsstore', 'x86_64') and
          not fits('windowsstore-x86_64', 'windows', 'x86_64'), 'Xbox / Store binaries are told apart')
    check(fits('android-armv7', 'android', 'aarch64') and fits('all', 'ios') and not fits('windows-x86_64', 'android', 'aarch64'), 'other platforms as before')
    check(arch('windows', 'AMD64', 32, 'x') == 'i686' and arch('windows', 'ARM64', 64, '[MSC v.19 64 bit (AMD64)]') == 'x86_64' and
          arch('android', 'aarch64', 32, 'x') == 'aarch64', 'Windows: the CPU type of the process, not of the machine')
    check([binfix.major_differs(v, k) for v, k in (('21.5.25', 21), ('21.5.25', 22), ('21.11.0', 20), ('3.0.1', 21), ('', 21), ('21.1', 0))] ==
          [False, True, True, False, False, False], 'a binary of another Kodi version is recognised')
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, 'b.txt')
        got = [depov.old_build(p)]
        for v in ('TeleNova 9.4.9\n', 'BN Stream 3.1.1', 'TeleNova 10.0.0'):
            with open(p, 'w') as f:
                f.write(v)
            got.append(depov.old_build(p))
        check(got == [False, False, True, False], 'add-ons are switched off only on a box with a build before 4.0')
    check('plugin.video.dailymotion_com' not in depov.REMOVED, 'Dailymotion (used by hubwait) stays on')


def kodi19_layer():
    import kodi19
    calls = []

    class Old:                                   # the list item and tags of Kodi 19
        def __getattr__(self, name):
            if name in ('setInfo', 'setCast', 'setRating', 'setUniqueIDs'):
                return lambda *a: calls.append((name,) + a)
            raise AttributeError(name)

        def getVideoInfoTag(self):
            return types.SimpleNamespace(getTitle=lambda: 'T')
        getMusicInfoTag = getVideoInfoTag
    sys.modules['xbmc'] = types.SimpleNamespace(executeJSONRPC=lambda q: json.dumps({'result': {'item': {'uniqueid': {'tmdb': '77'}}}}))
    tag = kodi19.vtag(Old())
    tag.setPlot('p')
    tag.setGenres(['a'])
    tag.setRating(7.5, 3, 'tmdb', True)
    tag.setUniqueIDs({'tmdb': 5}, 'tmdb')
    tag.setCast([kodi19.Actor('N', 'R', 1, 'u')])
    kodi19.mtag(Old()).setComment('c')
    check(calls == [('setInfo', 'video', {'plot': 'p'}), ('setInfo', 'video', {'genre': ['a']}), ('setRating', 'tmdb', 7.5, 3, True),
                    ('setUniqueIDs', {'tmdb': '5'}, 'tmdb'), ('setCast', [{'name': 'N', 'role': 'R', 'order': '1', 'thumbnail': 'u'}]),
                    ('setInfo', 'music', {'comment': 'c'})] and tag.getTitle() == 'T', 'Kodi 19: the setters go through setInfo / setCast')
    check(kodi19.uid(types.SimpleNamespace()) == '77' and kodi19.uid(types.SimpleNamespace(getUniqueID=lambda k: k)) == 'tmdb', 'TMDB id of the playing video')
    new = types.SimpleNamespace(setTitle=1)
    check(kodi19.vtag(types.SimpleNamespace(getVideoInfoTag=lambda: new)) is new, 'Kodi 20+: the real tag')
    used = set()
    for p in glob.glob(os.path.join(SRC, 'plugin.video.nova', '**', '*.py'), recursive=True):
        used |= set(re.findall(r'(?:\btag|tag\(li\))\.(set\w+)', text(p)))
    check(used and used <= set(kodi19.KEYS) | {'setRating', 'setUniqueIDs', 'setCast'}, 'every setter in use has a Kodi 19 form: %s' % sorted(used))
    s = '<settings version="2"><setting id="a" default="true">1</setting><setting id="b">x</setting><setting id="c" /></settings>'
    check(kodi19.has_values(s, {'a': '1', 'b': 'x'}) and not kodi19.has_values(s, {'a': '2'}) and not kodi19.has_values('', {'a': '1'}), 'settings compared by value')


@contextlib.contextmanager
def nova_lib(**fake):
    """import plugin.video.nova modules as a package next to stub modules"""
    keep = dict(sys.modules)
    pkg = types.ModuleType('nlib')
    pkg.__path__ = [LIB]
    sys.modules['nlib'] = pkg
    for k, v in fake.items():
        sys.modules[k.replace('__', '.')] = v
    try:
        yield
    finally:
        for k in set(sys.modules) - set(keep):
            del sys.modules[k]
        sys.modules.update(keep)


def pvr_files():
    """IPTV Simple: Kodi 19 reads settings.xml, later versions instance-settings-1.xml"""
    import importlib
    for kodi, name in (('19.5 (19.5.0)', 'settings.xml'), ('20.5', 'instance-settings-1.xml'), ('21.3', 'instance-settings-1.xml')):
        with tempfile.TemporaryDirectory() as d:
            common = types.SimpleNamespace(monitor=lambda: None, T=None, load=None, save=None, PROFILE=d, log=None, MEDIA='')
            xbmc = types.SimpleNamespace(getInfoLabel=lambda k: kodi, getCondVisibility=lambda c: True)
            with nova_lib(xbmc=xbmc, xbmcgui=types.SimpleNamespace(), nlib__common=common,
                          xbmcvfs=types.SimpleNamespace(translatePath=lambda p: d + os.sep)):
                iptv = importlib.import_module('nlib.iptv')
                iptv.install_addon = lambda a: 'fresh'
                iptv._addon_enabled = lambda: True
                iptv._rpc = lambda *a, **k: {'result': {'value': True}}
                xbmc.getCondVisibility = lambda c: False
                first = iptv.configure_pvr()
                files = os.listdir(d)
                s = text(d, name) if name in files else ''
                check(first == 'fresh' and files == [name] and 'id="m3uPath"' in s and ('kodi_addon_instance' in s) == (name != 'settings.xml'),
                      'IPTV Simple settings on Kodi %s: %s' % (kodi, files))
                if s and name == 'settings.xml':     # Kodi 19 saved the file in its own layout: no restart of live TV
                    with open(os.path.join(d, name), 'w', encoding='utf-8') as f:
                        f.write(s.replace('id="m3uCache"', 'id="m3uCache" default="true"').replace('</settings>', '<setting id="other">1</setting></settings>'))
                xbmc.getCondVisibility = lambda c: True
                check(iptv.configure_pvr() is True, 'IPTV Simple on Kodi %s: unchanged values do not restart it' % kodi)


def box_migration():
    import binfix
    gen = text(os.path.join(SRC, 'qa', 'data', 'gen_949.xml')).replace('\r\n', '\n').encode('utf-8')
    for build, body, left in ((True, gen, ['bn_back.xml']), (True, b'MINE', ['gen.xml']), (False, gen, ['gen.xml'])):
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(os.path.join(d, 'keymaps'))
            with open(os.path.join(d, 'keymaps', 'gen.xml'), 'wb') as f:
                f.write(body)
            if build:
                open(os.path.join(d, 'novatv_build.txt'), 'w').close()
            asked = []
            done = binfix.safe_settings(d, lambda m, **k: asked.append(k) or {'result': True})
            check(done == build and asked == ([{'setting': 'addons.updatemode', 'value': 0}] if build else []) and os.listdir(os.path.join(d, 'keymaps')) == left,
                  'existing box (build: %s): update mode and key map %s' % (build, left))


def binary_exchange():
    """a binary of another Kodi version is taken away only for a replacement that exists, and comes back when it fails"""
    import importlib
    for known, works, want in (('21.5.25', True, 'old'), ('22.0.1', False, 'old'), ('22.0.1', True, 'new'), (None, True, 'old')):
        with tempfile.TemporaryDirectory() as home:
            mine = os.path.join(home, 'addons', 'pvr.iptvsimple')
            os.makedirs(mine)
            os.makedirs(os.path.join(home, 'database'))
            with open(os.path.join(mine, 'addon.xml'), 'w') as f:
                f.write(addon('pvr.iptvsimple', '21.5.25', 'windows-x86_64'))
            if known:
                c = sqlite3.connect(os.path.join(home, 'database', 'Addons33.db'))
                c.execute('CREATE TABLE addons (id INTEGER PRIMARY KEY, addonID TEXT, version TEXT)')
                c.execute("INSERT INTO addons (addonID, version) VALUES ('pvr.iptvsimple', ?)", (known,))
                c.commit()
                c.close()
            store = {'firstrun.json': {}}

            def install(aid):
                if aid == 'pvr.iptvsimple' and works:
                    os.makedirs(mine)
                    with open(os.path.join(mine, 'addon.xml'), 'w') as f:
                        f.write('new')
                return works
            xbmc = types.SimpleNamespace(getInfoLabel=lambda k: '22.0', getCondVisibility=lambda c: 'pvr.iptvsimple' in c, executebuiltin=lambda c: None,
                                         sleep=lambda n: None, executeJSONRPC=lambda q: '{}')
            with nova_lib(xbmc=xbmc, xbmcvfs=types.SimpleNamespace(translatePath=lambda p: os.path.join(home, *p.split('://')[1].replace('home/', '', 1).split('/'))),
                          nlib__common=types.SimpleNamespace(load=lambda n, d: dict(store.get(n, d)), save=store.__setitem__),
                          nlib__iptv=types.SimpleNamespace(install_addon=install, repo_knows=lambda a: False)):
                b = importlib.import_module('nlib.binfix')
                b.current_platform = lambda: ('windows', 'x86_64')
                b.youtube_mode = lambda log: None
                b.ensure(lambda *a: None)
            now = text(mine, 'addon.xml') if os.path.exists(os.path.join(mine, 'addon.xml')) else ''
            check(('new' if now == 'new' else 'old' if '21.5.25' in now else '') == want and not glob.glob(os.path.join(home, 'nova_old_*')) and
                  bool(store['firstrun.json'].get('binfix')) == (known == '22.0.1'), 'Kodi 22, repository has %s, download works: %s -> %s copy' % (known, works, want))


# ------------------------------------------------------------------ 2. the wizard
def addon(aid, ver='1.0.0', plat='all', req=''):
    return '<addon id="%s" name="x" version="%s"><requires>%s</requires><extension><platform>%s</platform></extension></addon>' % (
        aid, ver, ''.join('<import addon="%s"/>' % r for r in req.split()), plat)


TABLE = ("CREATE TABLE installed (id INTEGER PRIMARY KEY, addonID TEXT UNIQUE, enabled BOOLEAN, installDate TEXT, lastUpdated TEXT, "
         "lastUsed TEXT, origin TEXT NOT NULL DEFAULT '', disabledReason INTEGER NOT NULL DEFAULT 0)")


def make_db(path, rows):
    c = sqlite3.connect(path)
    c.execute(TABLE)
    c.execute('CREATE TABLE update_rules (id INTEGER PRIMARY KEY, addonID TEXT, updateRule INTEGER)')
    c.execute("INSERT INTO update_rules (addonID, updateRule) VALUES ('resource.language.he_il', 1), ('plugin.video.mine', 1)")
    c.executemany('INSERT INTO installed (addonID, enabled, origin) VALUES (?, ?, ?)', rows)
    c.commit()
    c.close()


def mini_build(tmp):
    dbp = os.path.join(tmp, 'ship.db')
    make_db(dbp, [('skin.fentastic', 1, 'x'), ('plugin.video.nova', 1, 'repository.telenova'), ('pvr.iptvsimple', 0, 'repository.xbmc.org')])
    with open(dbp, 'rb') as f:
        db = f.read()
    files = {'addons/plugin.video.nova/addon.xml': addon('plugin.video.nova', '10.0.0', req='script.module.used'),
             'addons/plugin.video.nova/default.py': 'NEW', 'addons/skin.fentastic/addon.xml': addon('skin.fentastic'),
             'addons/repository.telenova/addon.xml': addon('repository.telenova'),
             'addons/plugin.program.novawizard/addon.xml': 'SHIPPED',
             'addons/pvr.iptvsimple/addon.xml': addon('pvr.iptvsimple', '21.11.0', 'windows-x86_64'),
             'userdata/guisettings.xml': '<settings><setting id="lookandfeel.skin">skin.fentastic</setting>BUILD</settings>',
             'userdata/advancedsettings.xml': '<advancedsettings>BUILD</advancedsettings>', 'userdata/keymaps/bn_back.xml': '<keymap/>',
             'userdata/addon_data/plugin.video.nova/settings.xml': 'BUILD', 'userdata/addon_data/skin.fentastic/settings.xml': 'BUILD',
             'userdata/novatv_build.txt': 'TeleNova 10.0.0', 'userdata/novatv_addons.txt': 'plugin.video.nova\nskin.fentastic\n',
             'userdata/Database/Addons33.db': db, 'media/big.bin': os.urandom(900000)}
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w', zipfile.ZIP_DEFLATED) as z:
        for n, body in files.items():
            z.writestr(n, body)
    return b.getvalue()


class Site(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.0'
    zip = b''
    cut = [0]            # how many answers break off in the middle
    stale = [0]          # how many times build.json still names a file that is gone
    starts = []

    def log_message(self, *a):
        pass

    def do_GET(self):
        if self.path.startswith('/build.json'):
            name = 'gone.zip' if self.stale[0] else 'b.zip'
            self.stale[0] = max(0, self.stale[0] - 1)
            body = json.dumps({'version': '10.0.0', 'kodi': '21', 'kodi_min': 21, 'kodi_max': 22, 'url': 'http://127.0.0.1:%d/%s' % (self.server.server_port, name),
                               'size': len(self.zip), 'sha256': hashlib.sha256(self.zip).hexdigest()}).encode()
        elif self.path == '/b.zip':
            at = int(re.search(r'=(\d+)-', self.headers['Range']).group(1))
            self.starts.append(at)
            body = self.zip[at:]
            self.send_response(206)
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            if self.cut[0]:
                self.cut[0] -= 1
                body = body[:len(body) // 2]
            self.wfile.write(body)
            return
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def run_wizard(home, port, choice, kodi='21.3 (21.3.0)', plat=('System.Platform.Windows',), yes=False, free=None, hook=None, cancel_install=False):
    said, built, exits = [], [], []

    class Dialog:
        def ok(self, *a):
            said.append(a[-1])

        def select(self, *a):
            return choice

        def yesno(self, *a):
            said.append(a[-1])
            return yes
    last = ['']                                       # 11.8.0: cancel_install = Cancel pressed while unpacking
    prog = types.SimpleNamespace(create=lambda *a: None, update=lambda *a: last.__setitem__(0, str(a[-1])),
                                 iscanceled=lambda: cancel_install and 'Installing' in last[0], close=lambda: None)
    sys.modules['xbmc'] = types.SimpleNamespace(
        getLanguage=lambda *a: 'en', ISO_639_1=0, LOGWARNING=2, log=lambda *a: None, getInfoLabel=lambda k: kodi,
        getCondVisibility=lambda c: c in plat, executebuiltin=built.append)
    sys.modules['xbmcaddon'] = types.SimpleNamespace(Addon=lambda: types.SimpleNamespace(getAddonInfo=lambda k: 'plugin.program.novawizard'))
    sys.modules['xbmcgui'] = types.SimpleNamespace(Dialog=Dialog, DialogProgress=lambda: prog)
    sys.modules['xbmcvfs'] = types.SimpleNamespace(translatePath=lambda p: os.path.join(home, '' if 'home' in p else 'temp') + os.sep)
    src = text(WIZ, 'default.py').replace('https://bennymat93.github.io/TeleNova/build.json', 'http://127.0.0.1:%d/build.json' % port)
    real, usage, pause = os._exit, shutil.disk_usage, time.sleep

    def leave(code):
        raise SystemExit(code)
    os._exit, time.sleep = leave, lambda s: None
    if free is not None:
        shutil.disk_usage = lambda p: types.SimpleNamespace(free=free)
    try:
        with (hook or contextlib.nullcontext()):
            exec(compile(src, 'wizard', 'exec'), {'__name__': '__main__'})
    except SystemExit as e:
        exits.append(e.code)
    finally:
        os._exit, shutil.disk_usage, time.sleep = real, usage, pause
    return ' | '.join(said), built, exits


def make_home(tmp, build='TeleNova 9.4.9'):
    home = tempfile.mkdtemp(dir=tmp)
    files = {'addons/plugin.video.nova/addon.xml': addon('plugin.video.nova', '9.4.9', req='script.module.used'), 'addons/plugin.video.nova/default.py': 'OLD',
             'addons/plugin.program.novawizard/addon.xml': 'RUNNING', 'addons/plugin.video.mine/addon.xml': addon('plugin.video.mine', req='script.module.shared'),
             'addons/plugin.video.dropped/addon.xml': addon('plugin.video.dropped'), 'addons/script.module.shared/addon.xml': addon('script.module.shared'),
             'userdata/guisettings.xml': '<settings version="2">\n    <setting id="lookandfeel.skin" default="true">skin.estuary</setting>MINE\n</settings>',
             'userdata/advancedsettings.xml': 'MINE', 'userdata/keymaps/gen.xml': 'MINE', 'userdata/addon_data/plugin.video.nova/settings.xml': 'MINE',
             'userdata/addon_data/plugin.video.telescope/tg.session': 'MINE', 'temp/nova_keep/plugin.video.nova/settings.xml': 'COPY'}
    if build:
        files['userdata/novatv_build.txt'] = build
        files['userdata/novatv_addons.txt'] = 'plugin.video.nova\nplugin.video.dropped\nscript.module.shared\n'
    for n, body in files.items():
        os.makedirs(os.path.dirname(os.path.join(home, n)), exist_ok=True)
        with open(os.path.join(home, n), 'w', encoding='utf-8') as f:
            f.write(body)
    os.makedirs(os.path.join(home, 'userdata', 'Database'))
    make_db(os.path.join(home, 'userdata', 'Database', 'Addons33.db'), [('plugin.video.nova', 1, 'repository.telenova'), ('plugin.video.mine', 0, 'mine')])
    return home


def snapshot(home):
    out = {}
    for dp, dn, fn in os.walk(home):
        for f in fn:
            with open(os.path.join(dp, f), 'rb') as h:
                out[os.path.relpath(os.path.join(dp, f), home)] = h.read()
    return out


@contextlib.contextmanager
def broken(names):
    """writing a destination whose path ends with one of names fails, as on a locked file"""
    rep, cop = os.replace, shutil.copyfile

    def bad(p):
        p = str(p).replace(os.sep, '/')
        return 'nova_back' not in p and 'nova_stage' not in p and p.endswith(names)

    def replace(a, b):
        if bad(b) and 'nova_stage' in str(a):
            raise PermissionError(13, 'locked')
        return rep(a, b)

    def copy(a, b, **k):
        if bad(b) and 'nova_stage' in str(a):
            raise PermissionError(13, 'locked')
        return cop(a, b, **k)
    os.replace, shutil.copyfile = replace, copy
    try:
        yield
    finally:
        os.replace, shutil.copyfile = rep, cop


@contextlib.contextmanager
def late_error():
    """os.listdir fails once the new files are in place"""
    real = os.listdir

    def listdir(p='.'):
        if str(p).endswith(('addons', 'nova_keep')):
            raise PermissionError(13, 'locked')
        return real(p)
    os.listdir = listdir
    try:
        yield
    finally:
        os.listdir = real


def rules(home):
    c = sqlite3.connect(os.path.join(home, 'userdata', 'Database', 'Addons33.db'))
    try:
        return sorted(r[0] for r in c.execute('SELECT addonID FROM update_rules'))
    finally:
        c.close()


def wizard():
    tmp = tempfile.mkdtemp()
    Site.zip = mini_build(tmp)
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Site)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    port = srv.server_port
    try:
        # Kodi versions the full build is not for: no file changes
        for kodi, word, yes, cmd in (('18.9 (18.9.0)', 'kodi.tv', True, []), ('19.5 (19.5.0)', 'Install only', True, ['InstallAddon(plugin.video.nova)']), ('20.5 (20.5.0)', 'Install only', True, ['InstallAddon(plugin.video.nova)']),
                                     ('23.0-ALPHA1 (22.90.701)', 'Install only', False, []), ('', 'kodi.tv', True, [])):
            home = make_home(tmp)
            was = snapshot(home)
            said, built, exits = run_wizard(home, port, 1, kodi, yes=yes)
            check(word in said and built == cmd and not exits and snapshot(home) == was, 'Kodi "%s": message, nothing changed' % kodi)
        home = make_home(tmp)
        was = snapshot(home)
        said, built, exits = run_wizard(home, port, 0, free=20 * 1000000)
        check('Not enough free space' in said and not exits and snapshot(home) == was, 'full disk: said before the download, nothing changed')
        # one file that cannot be written
        for locked in (('media/big.bin',), ('userdata/novatv_build.txt',)):
            home = make_home(tmp)
            was = {k: v for k, v in snapshot(home).items()}
            said, built, exits = run_wizard(home, port, 1, hook=broken(locked))
            now = {k: v for k, v in snapshot(home).items() if 'novatv_original' not in k}
            check('not completed' in said and not exits and now == was, 'a locked file (%s): every previous file is back, no "Installed"' % locked[0])
        # update of a TeleNova box
        home = make_home(tmp)
        Site.cut[0], Site.stale[0], Site.starts[:] = 2, 1, []
        said, built, exits = run_wizard(home, port, 0, plat=('System.Platform.Android',))
        rd = lambda n: text(home, *n.split('/'))
        ex = lambda n: os.path.exists(os.path.join(home, *n.split('/')))
        rows = lambda: {r[0]: r[1:] for r in con(home)}
        check(exits == [1] and 'Installed' in said, 'update finishes: %s' % said)
        check(len(Site.starts) == 3 and 0 < Site.starts[1] < Site.starts[2], 'a dropped download continues from the last byte, a 404 reloads build.json')
        check(rd('addons/plugin.video.nova/default.py') == 'NEW' and rd('addons/plugin.program.novawizard/addon.xml') == 'RUNNING', 'update: new files, running wizard untouched')
        check(all(rd('userdata/' + n) == 'MINE' for n in ('advancedsettings.xml', 'keymaps/gen.xml', 'addon_data/plugin.video.nova/settings.xml',
                                                         'addon_data/plugin.video.telescope/tg.session')) and 'skin.estuary' in rd('userdata/guisettings.xml'),
              'update: settings, key map and accounts untouched')
        check(ex('addons/plugin.video.mine') and ex('addons/script.module.shared') and not ex('addons/plugin.video.dropped'),
              'update removes only what an older build brought and nothing needs')
        check(rows()['plugin.video.mine'] == (0, 'mine') and rows()['skin.fentastic'][0] == 1 and rows()['repository.telenova'] == (1, 'repository.telenova'),
              'update: the viewer\'s add-on rows stay, new add-ons are on')
        check(not ex('addons/pvr.iptvsimple') and not ex('temp/nova_keep') and not ex('nova_stage') and not ex('nova_back') and not ex('temp/novatv_build.zip'),
              'update: no Windows binary on Android, nothing left behind')
        check(rules(home) == ['plugin.video.mine'], 'update: Hebrew texts update again, the viewer\'s own rule stays')
        # an add-on that is newer than the build's
        for ver, kept in (('10.0.1', True), ('10.0.0+matrix.1', True), ('10.0.0~beta1', False), ('9.10.0', False)):
            for choice in (0, 1):
                home = make_home(tmp)
                with open(os.path.join(home, 'addons', 'plugin.video.nova', 'addon.xml'), 'w') as f:
                    f.write(addon('plugin.video.nova', ver))
                run_wizard(home, port, choice)
                keep = kept and choice == 0
                check(rd('addons/plugin.video.nova/default.py') == ('OLD' if keep else 'NEW') and (ver in rd('addons/plugin.video.nova/addon.xml')) == keep,
                      'installed %s, build 10.0.0, choice %d: kept = %s' % (ver, choice, keep))
        # 11.8.0: Cancel while the build is unpacked: nothing changes, nothing is left behind
        home = make_home(tmp)
        before = snapshot(home)
        said, built, exits = run_wizard(home, port, 0, cancel_install=True)
        check(not exits and snapshot(home) == before and not ex('nova_stage') and not ex('temp/novatv_build.zip'),
              'Cancel while unpacking: Kodi untouched, no staged files or download left')
        # an error after the swap
        for build in ('', 'TeleNova 9.4.9'):
            home = make_home(tmp, build=build)
            said, built, exits = run_wizard(home, port, 0, hook=late_error())
            check('run the wizard again' in said and not exits and not ex('nova_back') and not ex('temp/novatv_build.zip') and ex('userdata/novatv_build.txt') == bool(build),
                  'error after the swap (build "%s"): said so, nothing left, a first install is done again' % build)
        home = make_home(tmp, build='')
        with open(os.path.join(home, 'userdata', 'guisettings.xml'), 'wb') as f:
            f.write(b'<settings><setting id="lookandfeel.skin">skin.estuary</setting>\xff\xe9</settings>')
        said, built, exits = run_wizard(home, port, 0)
        with open(os.path.join(home, 'userdata', 'guisettings.xml'), 'rb') as f:
            check(exits == [1] and f.read() == b'<settings><setting id="lookandfeel.skin">skin.fentastic</setting>\xff\xe9</settings>', 'settings that are not UTF-8 stay as they are')
        check(len(rules(home)) == 2, 'first install: update rules untouched')
        # "update" chosen on somebody's own Kodi
        home = make_home(tmp, build='')
        said, built, exits = run_wizard(home, port, 0)
        g = rd('userdata/guisettings.xml')
        check(exits == [1] and 'skin.fentastic</setting>MINE' in g and 'estuary' not in g and ex('addons/plugin.video.dropped'), 'first install with "update": only the skin setting changes')
        check('estuary' in rd('userdata/novatv_original/guisettings.xml'), 'first install: the original settings are kept aside')
        # fresh
        home = make_home(tmp)
        said, built, exits = run_wizard(home, port, 1)
        check(exits == [1] and 'BUILD' in rd('userdata/guisettings.xml') and not ex('addons/plugin.video.mine') and not ex('userdata/keymaps/gen.xml') and
              not ex('userdata/addon_data/plugin.video.telescope') and rd('userdata/addon_data/plugin.video.nova/settings.xml') == 'BUILD' and not ex('temp/nova_keep'),
              'fresh install: add-ons, accounts and settings replaced')
        # binaries
        # 11.9.0: the wizard asks Kodi for the platform (stubbed as Windows here) and the Python process for its
        # bitness, never sys.platform: the 64-bit binary fits on any 64-bit test host, not only on Windows
        fit = sys.maxsize > 2 ** 32 and 'arm' not in sys.version.lower()
        check(ex('addons/pvr.iptvsimple') == fit, 'Kodi 21 on 64-bit Windows gets the binary that fits it')
        for kodi, plat in (('22.0-RC2 (21.90.902)', ('System.Platform.Windows',)), ('21.3', ('System.Platform.Windows', 'System.Platform.UWP'))):
            home = make_home(tmp)
            said, built, exits = run_wizard(home, port, 1, kodi, plat)
            check(exits == [1] and not ex('addons/pvr.iptvsimple'), 'no Kodi 21 desktop DLL on %s %s' % (kodi, plat[-1]))
        # no usable add-on database: the skin is not switched
        home = make_home(tmp, build='')
        os.remove(os.path.join(home, 'userdata', 'Database', 'Addons33.db'))
        said, built, exits = run_wizard(home, port, 0)
        check('could not be switched on' in said and not exits and 'estuary' in rd('userdata/guisettings.xml') and not ex('userdata/novatv_build.txt'), 'add-ons cannot be enabled: skin kept, said so')
    finally:
        srv.shutdown()
        srv.server_close()
        shutil.rmtree(tmp, ignore_errors=True)


def con(home):
    c = sqlite3.connect(os.path.join(home, 'userdata', 'Database', 'Addons33.db'))
    try:
        assert c.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
        return c.execute('SELECT addonID, enabled, origin FROM installed').fetchall()
    finally:
        c.close()


# ------------------------------------------------------------------ 3. the staged build
def staged(root):
    for p in glob.glob(os.path.join(root, '**', '*.xml'), recursive=True):
        try:
            ET.parse(p)
        except ET.ParseError as e:
            check(False, 'valid XML: %s (%s)' % (os.path.relpath(p, root), e))
    check(not os.path.exists(os.path.join(root, 'userdata', 'keymaps', 'gen.xml')), 'keymaps/gen.xml belongs to the Keymap Editor')
    gui = text(root, 'userdata', 'guisettings.xml')
    check('<setting id="addons.updatemode">0</setting>' in gui, 'official add-ons are updated from the official repository only')
    mods = os.path.join(root, 'addons', 'service.subtitles.All_Subs', 'resources', 'modules')
    for rel in (('parse_torrent_title', '__init__.py'), ('auto_translate', 'httpx', '_models.py'), ('auto_translate', 'googletrans', 'gtoken.py')):
        p = os.path.join(mods, *rel)
        if os.path.exists(p):
            check(not python_problems(p), 'All_Subs on Python 3.14: %s %s' % (rel[-1], python_problems(p)))
    xml = os.path.join(root, 'addons', 'skin.fentastic', 'xml')
    skin = '\n'.join(text(p) for p in glob.glob(os.path.join(xml, '*.xml')))
    fonts = set(re.findall(r'<name>([^<]+)</name>', text(xml, 'Font.xml')))
    for fn in ('DialogVideoManager.xml', 'MyPVRProviders.xml'):
        check(os.path.exists(os.path.join(xml, fn)), 'skin window %s' % fn)
        if not os.path.exists(os.path.join(xml, fn)):
            continue
        s = text(xml, fn)
        miss = [i for i in re.findall(r'<include>([^<]+)</include>', s) + re.findall(r'<include content="([^"]+)"', s) if '<include name="%s"' % i not in skin]
        miss += [i for i in re.findall(r'\$VAR\[(\w+)', s) if '<variable name="%s"' % i not in skin]
        miss += [i for i in re.findall(r'\$EXP\[(\w+)', s) if '<expression name="%s"' % i not in skin]
        miss += [i for i in re.findall(r'<(?:top|bottom|itemgap|depth)>([A-Za-z]\w+)<', s) if '<constant name="%s"' % i not in skin]
        miss += [i for i in re.findall(r'<font>([^<]+)</font>', s) if i not in fonts]
        check(not miss, '%s uses only what the skin has: missing %s' % (fn, miss))


if __name__ == '__main__':
    source_rules()
    helpers()
    kodi19_layer()
    pvr_files()
    box_migration()
    binary_exchange()
    wizard()
    if len(sys.argv) > 1:
        staged(sys.argv[1])
    print('t_kodi_compat: %d checks, %d failed' % (COUNT[0], len(FAILED)))
    sys.exit(1 if FAILED else 0)
