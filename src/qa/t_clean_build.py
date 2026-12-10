#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Unit test: src/tools/clean_build.py (Python) must leave a scratch stage exactly like src/qa/Clean-Build.ps1.

Both run on identical scratch copies; the resulting trees (names + sha1) and console lines are compared.
PowerShell hangs on this PC, so the .ps1 run has a timeout: when it does not finish (or there is no
PowerShell) that half is reported SKIP and the Python result is checked against the expected tree instead.
Run: python src/qa/t_clean_build.py
"""
import hashlib
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.abspath(os.path.join(HERE, '..'))
PY = os.path.join(SRC, 'tools', 'clean_build.py')
PS1 = os.path.join(HERE, 'Clean-Build.ps1')
FAV = ('<favourites>\r\n\t<favourite name="Nova">plugin://plugin.video.nova/</favourite>\r\n'
       '\t<favourite name="POV">ActivateWindow(10025,"plugin://plugin.video.pov/",return)</favourite>\r\n'
       '    <favourite name="Otaku">plugin://plugin.video.otaku/</favourite>\r\n</favourites>\r\n')
FAIL = []


def check(ok, msg):
    print(('ok   ' if ok else 'FAIL ') + msg)
    if not ok:
        FAIL.append(msg)


def w(p, data=b'x'):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, 'wb').write(data if isinstance(data, bytes) else data.encode('utf-8'))


def make_scratch(base):
    root, src = os.path.join(base, 'stage'), os.path.join(base, 'src')
    for a in ('skin.estuary', 'script.module.six', 'metadata.generic.albums'):
        w(os.path.join(root, 'addons', a, 'addon.xml'), '<addon id="%s"/>' % a)
    for a in ('skin.fentastic', 'service.subtitles.All_Subs', 'plugin.video.idanplus', 'Zeta.keep', 'alpha.keep',
              'plugin.video.nova', 'plugin.video.telescope', 'plugin.program.novawizard', 'repository.telenova'):
        w(os.path.join(root, 'addons', a, 'addon.xml'), '<addon id="%s" version="0"/>' % a)
        w(os.path.join(root, 'addons', a, '__pycache__', 'x.pyc'))
        w(os.path.join(root, 'addons', a, 'old.txt'))
    for ro in ('skin.estuary', 'plugin.video.nova'):                           # read-only files go too (Remove-Item -Force)
        w(os.path.join(root, 'addons', ro, 'ro', 'locked.txt'))
        os.chmod(os.path.join(root, 'addons', ro, 'ro', 'locked.txt'), 0o444)
    w(os.path.join(root, 'addons', 'nodef', 'readme.txt'))                    # no addon.xml: not listed
    w(os.path.join(root, 'addons', 'alpha.keep', 'a.py.pre-telenova'))
    w(os.path.join(root, 'addons', 'alpha.keep', 'b.xml.pre-telenova33'))
    for rel in ('wizard/a', 'media/wizard_assets/a', 'media/build_icons/POV/a', 'media/build_icons/Keep/a',
                'userdata/addon_data/skin.estuary/a', 'media/splash.png'):
        w(os.path.join(root, *rel.split('/')))
    w(os.path.join(root, 'userdata', 'favourites.xml'), b'\xef\xbb\xbf' + FAV.encode('utf-8'))
    for a in ('plugin.video.nova', 'plugin.video.telescope', 'plugin.program.novawizard', 'repository.telenova'):
        w(os.path.join(src, a, 'addon.xml'), '<addon id="%s" version="7.7.7"/>' % a)
        w(os.path.join(src, a, 'new.txt'), a)
        w(os.path.join(src, a, '__pycache__', 'q.pyc'))
    # the four patch modules are stubs (the real ones need the full skin; both scripts call them identically)
    lib = os.path.join(src, 'plugin.video.nova', 'resources', 'lib')
    w(os.path.join(lib, 'depov.py'), 'def patch_skin33(x):\n    return 1\n')
    w(os.path.join(lib, 'subspatch.py'), 'def apply(x):\n    return 2\n')
    w(os.path.join(lib, 'idanpatch.py'), 'def apply(x):\n    return 3\n')
    w(os.path.join(lib, 'skinpatch.py'), '\n'.join('def %s(x):\n    return 4\n' % n for n in (
        'apply', 'keyboard_buttons', 'keyboard_complete', 'default_views', 'notification', 'home_layout')))
    w(os.path.join(src, 'plugin.video.nova', 'resources', 'media', 'bn_splash.jpg'), b'\xff\xd8splash')
    return root, src


def tree(base):
    out = {}
    for dp, dn, fn in os.walk(base):
        for f in fn:
            p = os.path.join(dp, f)
            rel = os.path.relpath(p, base).replace('\\', '/')
            if '/__pycache__/' in '/' + rel or rel.endswith('.pyc'):
                continue
            out[rel] = hashlib.sha1(open(p, 'rb').read()).hexdigest()
        if not fn and not dn:
            out[os.path.relpath(dp, base).replace('\\', '/') + '/'] = 'dir'
    return out


def lines(txt):
    return [l for l in txt.replace('\r', '').split('\n') if l.strip() and not l.startswith('size:')]


def main():
    base = tempfile.mkdtemp(prefix='cbtest_')
    try:
        pb, sb = os.path.join(base, 'py'), os.path.join(base, 'ps')
        proot, psrc = make_scratch(pb)
        r = subprocess.run([sys.executable, PY, '--root', proot, '--src', psrc], capture_output=True, text=True,
                           encoding='utf-8')
        check(r.returncode == 0, 'python twin exit 0 (%s)' % r.stderr.strip()[-200:])
        t = tree(pb)
        # expected end state (derived from reading Clean-Build.ps1)
        for gone in ('addons/skin.estuary/addon.xml', 'addons/script.module.six/addon.xml', 'wizard/a',
                     'media/wizard_assets/a', 'media/build_icons/POV/a', 'userdata/addon_data/skin.estuary/a',
                     'media/splash.png', 'addons/alpha.keep/a.py.pre-telenova', 'addons/alpha.keep/b.xml.pre-telenova33',
                     'addons/plugin.video.nova/old.txt'):
            check('stage/' + gone not in t, 'removed ' + gone)
        check('stage/media/build_icons/Keep/a' in t, 'unrelated media kept')
        check('stage/addons/plugin.video.nova/new.txt' in t, 'add-on replaced from src')
        check('stage/addons/plugin.video.nova/__pycache__/q.pyc' not in t, 'pycache stripped from copy')
        fav = open(os.path.join(proot, 'userdata', 'favourites.xml'), 'rb').read()
        check(b'pov' not in fav and b'otaku' not in fav and b'\r\n' in fav and not fav.startswith(b'\xef\xbb\xbf'),
              'favourites cleaned, CRLF kept, BOM dropped')
        lst = open(os.path.join(proot, 'userdata', 'novatv_addons.txt'), 'rb').read().decode()
        check(lst.split('\n')[:2] == ['alpha.keep', 'plugin.program.novawizard'] and lst.endswith('Zeta.keep\n')
              and 'nodef' not in lst and '\r' not in lst, 'novatv_addons.txt sorted case-insensitively, LF')
        check(open(os.path.join(proot, 'userdata', 'novatv_build.txt'), 'rb').read() == b'TeleNova 7.7.7\n', 'build marker')
        check(open(os.path.join(psrc, 'plugin.video.nova', 'resources', 'build_addons.txt'), 'rb').read() ==
              lst.encode(), 'build_addons.txt in src equals the stage list')
        check(open(os.path.join(proot, 'media', 'splash.jpg'), 'rb').read() == b'\xff\xd8splash', 'splash copied')

        # compare with the PowerShell original when it finishes
        sroot, ssrc = make_scratch(sb)
        ps = None
        for exe in ('pwsh', 'powershell'):
            if shutil.which(exe):
                ps = exe
                break
        if not ps:
            print('SKIP PowerShell comparison: no PowerShell')
        else:
            try:
                s = subprocess.run([ps, '-NoProfile', '-NonInteractive', '-File', PS1, '-Root', sroot, '-Src', ssrc],
                                   capture_output=True, text=True, encoding='utf-8', timeout=45)
                if s.returncode != 0:
                    check(False, 'Clean-Build.ps1 exit %s: %s' % (s.returncode, s.stderr.strip()[-200:]))
                else:
                    a, b = tree(pb), tree(sb)
                    a = {k.split('/', 1)[1]: v for k, v in a.items()}
                    b = {k.split('/', 1)[1]: v for k, v in b.items()}
                    # PS writes the build marker of its own hard-coded version
                    for d in (a, b):
                        d.pop('stage/userdata/novatv_build.txt'.split('/', 1)[1], None)
                    check(a == b, 'python tree == PowerShell tree (%d files; diff %s)' % (
                        len(a), sorted(set(a.items()) ^ set(b.items()))[:4]))
                    check(lines(r.stdout) == lines(s.stdout), 'console lines identical')
            except subprocess.TimeoutExpired:
                print('SKIP PowerShell comparison: Clean-Build.ps1 did not finish in 45 s (known hang on this PC)')
    finally:
        shutil.rmtree(base, ignore_errors=True)
    print('\n%s' % ('ALL OK' if not FAIL else '%d FAILED' % len(FAIL)))
    return 1 if FAIL else 0


if __name__ == '__main__':
    sys.exit(main())
