# -*- coding: utf-8 -*-
"""src/tools/bump.py is the single writer of the version: run it on a temp copy of the tree and check every place,
web/version.js (self.WEB_VERSION) included. Never touches the real tree.  python src/qa/t_bump.py"""
import io, os, re, shutil, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, 'src', 'tools'))
import bump as B  # noqa: E402

FILES = [os.path.join('src', a, 'addon.xml') for a in B.ADDONS] + [
    os.path.join('src', 'qa', 'Clean-Build.ps1'), 'README.md', 'index.html',
    os.path.join('web', 'app.js'), os.path.join('web', 'version.js')]
fails = []


def ok(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        fails.append(what)


def read(root, rel):
    return io.open(os.path.join(root, rel), encoding='utf-8', newline='').read()


def addon_ver(s, a):
    m = re.search(r'<addon id="%s"[^>]*\bversion="([^"]+)"' % re.escape(a), s)
    return m and m.group(1)


def web_ver(s):
    m = B.WEB_RX.search(s)
    return m and m.group(0).split(m.group(2))[1]


# 0. the real tree is consistent now: web/version.js carries the add-ons' version, or a newer one after a web-only
#    release (10.0.7, 11.15.0: the owner set the Kodi add-ons aside) - never an older one
real = addon_ver(read(ROOT, os.path.join('src', 'plugin.video.nova', 'addon.xml')), 'plugin.video.nova')
web_now = web_ver(read(ROOT, os.path.join('web', 'version.js')))
nums = lambda v: tuple(int(x) for x in v.split('.'))
ok(nums(web_now) >= nums(real), 'web/version.js (%s) is not older than addon.xml (%s)' % (web_now, real))

# 1. pure helper
ok(B.web_version("self.WEB_VERSION = '1.2.3';\n", '7.8.9') == "self.WEB_VERSION = '7.8.9';\n", 'web_version single quotes')
ok(B.web_version('self.WEB_VERSION="1.2.3";', '7.8.9') == 'self.WEB_VERSION="7.8.9";', 'web_version double quotes')
ok(B.web_version('var x = 1;', '7.8.9') == 'var x = 1;', 'web_version leaves other text alone')

tmp = tempfile.mkdtemp(prefix='t_bump_')
try:
    for rel in FILES:
        d = os.path.join(tmp, os.path.dirname(rel))
        if not os.path.isdir(d):
            os.makedirs(d)
        shutil.copyfile(os.path.join(ROOT, rel), os.path.join(tmp, rel))
    for z in ('repository.telenova-3.1.0.zip', 'repository.telenova-%s.zip' % real, 'repository.telenova-1.0.0.zip'):
        io.open(os.path.join(tmp, z), 'wb').write(b'PK')
    before = dict((rel, read(tmp, rel)) for rel in FILES)
    log = []
    new = '99.8.7'
    changed = B.bump(tmp, new, 'test news', log=log.append)

    # 2. every file changed, and only the version-bearing text did
    ok(sorted(changed) == sorted(r.replace('\\', '/') for r in FILES), 'all %d files rewritten: %s' % (len(FILES), log))
    for a in B.ADDONS:
        ok(addon_ver(read(tmp, os.path.join('src', a, 'addon.xml')), a) == new, '%s addon.xml = %s' % (a, new))
    ok('<news>%s - test news ' % new in read(tmp, os.path.join('src', 'plugin.video.telescope', 'addon.xml')), 'news line')
    ok('"TeleNova %s`n"' % new in read(tmp, os.path.join('src', 'qa', 'Clean-Build.ps1')), 'Clean-Build marker')
    js = read(tmp, os.path.join('web', 'version.js'))
    ok(web_ver(js) == new, 'web/version.js WEB_VERSION = %s' % new)
    old_js = before[os.path.join('web', 'version.js')]
    ok(js.replace(new, web_now) == old_js and js.count(new) == 1, 'web/version.js: only the version changed')
    for rel in ('index.html', os.path.join('web', 'app.js')):
        s = read(tmp, rel)
        ok('repository.telenova-%s.zip' % new in s and not re.search(r'repository\.telenova-(?!%s)\d+\.\d+\.\d+\.zip'
                                                                     % re.escape(new), s), rel + ' zip links')
    ok(('repository.telenova-%s.zip' % new) in read(tmp, 'README.md'), 'README zip link')
    ok(sorted(f for f in os.listdir(tmp) if f.endswith('.zip')) == ['repository.telenova-3.1.0.zip'],
       'old root zips removed, 3.1.0 kept')

    # 3. a second run changes nothing; a bad version is refused before any write
    log2 = []
    ok(B.bump(tmp, new, '', log=log2.append) == [], 'second run: nothing to change')
    snap = read(tmp, os.path.join('web', 'version.js'))
    for bad in ('9.5', 'v9.5.0', '', '9.5.0-beta'):
        try:
            B.bump(tmp, bad)
            ok(False, 'refuses %r' % bad)
        except ValueError:
            ok(True, 'refuses %r' % bad)
    ok(read(tmp, os.path.join('web', 'version.js')) == snap, 'refused versions wrote nothing')
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print('T_BUMP %s (%d failed)' % ('OK' if not fails else 'FAILED', len(fails)))
sys.exit(1 if fails else 0)
