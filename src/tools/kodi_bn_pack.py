# -*- coding: utf-8 -*-
"""BN Stream on Kodi 21.3: the files that turn a stock Kodi into the BN Stream app (Android, Windows, Mac, iPhone/iPad).

    python src/tools/kodi_bn_pack.py payload OUT [--published REF] [--deps DIR] [--offline]
        OUT/addons/<id>/...   our add-ons (skin.bnstream, plugin.video.nova, plugin.video.telescope,
                              repository.telenova, resource.uisounds.nova) plus what they need from Kodi's
                              official repository (script.module.requests and its modules, the Hebrew language)
        OUT/media/            the start picture, the home logo and window icons that replace Kodi's
        OUT/payload.json      the add-on ids and versions
        OUT/seed/             the regular app's first-start settings from its published build (put in the profile at first start)
    python src/tools/kodi_bn_pack.py apply KODI_ROOT PAYLOAD
        KODI_ROOT is Kodi's own folder (special://xbmc: the one that holds addons/, system/, media/).
        Copies the add-ons in, lists them in system/addon-manifest.xml (optional="true": enabled at first start,
        can be switched off), and sets Kodi's first-start defaults: skin BN Stream, Hebrew, Israel,
        add-ons from any repository may update (so repository.telenova keeps the app current).
    python src/tools/kodi_bn_pack.py ios KODI_IPA PAYLOAD OUT_IPA
        Kodi's iPhone/iPad IPA as BN Stream (own bundle id, name, icons; unsigned, signed at install)
    python src/tools/kodi_bn_pack.py repaint RES_DIR
        Android: launcher icons and the TV banner under an unpacked app's res/ get the BN logo
    python src/tools/kodi_bn_pack.py icons OUT
        OUT/icon-<n>.png for the usual sizes, OUT/bnstream.ico (Windows), OUT/bnstream.icns (Mac)

The files that are not in git (resources/build.nvp, gdrive_client.json, the media folders) come from the add-on zip
that the TeleNova repository already publishes on gh-pages (--published, a git ref; default origin/gh-pages), so the
app carries exactly what Kodi users already download. Nothing secret is read from this machine.

Kodi's mirror (mirrors.kodi.tv) is read for the dependencies; --deps DIR takes them from a folder of installed
add-ons instead (for a test without network). Python 3.8 syntax."""
import argparse
import gzip
import io
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, 'src')
OURS = ('skin.bnstream', 'plugin.video.nova', 'plugin.video.telescope', 'repository.telenova',
        'resource.uisounds.nova')
EXTRA = ('resource.language.he_il',)
# Kodi 21's official repository reads these folders, newest first
MIRROR = 'https://mirrors.kodi.tv/addons/'
MIRROR_DIRS = ('omega', 'nexus', 'matrix')
# shipped inside Kodi 21.3 itself, or binary add-ons that come with each platform's build
KODI_HAS = re.compile(r'^(xbmc\.|kodi\.|inputstream\.|peripheral\.|script\.module\.pil$|resource\.language\.en_gb$)')
# optional imports we leave out on purpose: binary per platform, and the add-ons run without them
SKIP = ('script.module.pycryptodome',)
SKIP_DIRS = {'__pycache__', '.git'}
SKIP_EXT = ('.pyc', '.pyo', '.bak')
# files outside git that plugin.video.nova needs (see package.py NEEDS)
NEEDS = {'plugin.video.nova': ('resources/build.nvp', 'resources/gdrive_client.json', 'resources/media/fanart.jpg',
                               'resources/media/cats', 'resources/media/flags', 'resources/media/radio',
                               'resources/media/channels')}
DEFAULTS = (('lookandfeel.skin', 'skin.bnstream'),
            ('locale.language', 'resource.language.he_il'),
            ('locale.country', 'Israel'),
            ('addons.unknownsources', 'true'),
            ('addons.updatemode', '1'),
            # Benny (Dec 18): the big ".." folder row at the top of every list; the top bar has its own Back button
            ('filelists.showparentdiritems', 'false'))
# the published TeleNova build (gh-pages build.json): BN Stream carries the same add-ons and first-start settings as
# the regular app (Benny, Dec 18: "make everything work like in the app"), apart from the regular app's own skin and
# the wizard that installs it (in BN Stream it replaced the BN skin)
BUILD_SKIP = ('skin.fentastic', 'script.fentastic.helper', 'plugin.program.novawizard')
# userdata files of the build that BN Stream puts in place on a first start (only where the viewer has none)
SEED_FILES = ('userdata/advancedsettings.xml', 'userdata/sources.xml')
INK = (11, 15, 25)
LOGO = os.path.join(ROOT, 'ios-app', 'icon', 'AppIcon-1024.png')


def log(*a):
    print(*a)
    sys.stdout.flush()


def addon_info(folder):
    """(id, version, [(import id, optional)]) from <folder>/addon.xml"""
    root = ET.parse(os.path.join(folder, 'addon.xml')).getroot()
    imps = [(i.get('addon'), i.get('optional') == 'true') for i in root.iter('import')]
    return root.get('id'), root.get('version'), imps


def copy_addon(src, dst):
    if os.path.isdir(dst):
        shutil.rmtree(dst)
    for dp, dn, fn in os.walk(src):
        dn[:] = [d for d in dn if d not in SKIP_DIRS]
        rel = os.path.relpath(dp, src)
        os.makedirs(os.path.join(dst, rel), exist_ok=True)
        for f in fn:
            if not f.lower().endswith(SKIP_EXT):
                shutil.copy2(os.path.join(dp, f), os.path.join(dst, rel, f))


def published_zip(aid, ref):
    """the add-on zip that gh-pages publishes for aid, as bytes (None when absent)"""
    try:
        names = subprocess.check_output(['git', '-C', ROOT, 'ls-tree', '--name-only', ref, 'repo/%s/' % aid],
                                        universal_newlines=True).split()
    except subprocess.CalledProcessError:
        return None
    zips = [n for n in names if n.endswith('.zip')]
    if not zips:
        return None
    return subprocess.check_output(['git', '-C', ROOT, 'show', '%s:%s' % (ref, zips[-1])])


def fill_needs(aid, dst, ref):
    """copy the out-of-git files of aid from its published zip, only where the source tree lacks them"""
    need = [n for n in NEEDS.get(aid, ()) if not os.path.exists(os.path.join(dst, *n.split('/')))]
    if not need:
        return 0
    data = published_zip(aid, ref)
    if data is None:
        raise SystemExit('%s needs %s, and %s has no published zip for it' % (aid, ', '.join(need), ref))
    n = 0
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for name in z.namelist():
            rel = name.split('/', 1)[1] if '/' in name else ''
            if not rel or name.endswith('/'):
                continue
            if any(rel == p or rel.startswith(p + '/') for p in need):
                out = os.path.join(dst, *rel.split('/'))
                os.makedirs(os.path.dirname(out), exist_ok=True)
                with open(out, 'wb') as f:
                    f.write(z.read(name))
                n += 1
    missing = [p for p in need if not os.path.exists(os.path.join(dst, *p.split('/')))]
    if missing:
        raise SystemExit('%s: the published zip lacks %s' % (aid, ', '.join(missing)))
    return n


def vkey(v):
    return [int(x) if x.isdigit() else x for x in re.split(r'[.+~-]', v or '0')]


def mirror_index():
    """{id: (version, dir, [(import, optional)])} over the official repository's folders, newest dir wins"""
    idx = {}
    for d in MIRROR_DIRS:
        url = '%s%s/addons.xml.gz' % (MIRROR, d)
        log('reading', url)
        raw = urllib.request.urlopen(url, timeout=60).read()
        root = ET.fromstring(gzip.decompress(raw))
        for a in root.findall('addon'):
            aid, ver = a.get('id'), a.get('version')
            if aid in idx:
                continue
            imps = [(i.get('addon'), i.get('optional') == 'true') for i in a.iter('import')]
            idx[aid] = (ver, d, imps)
    return idx


def local_index(folder):
    idx = {}
    for name in sorted(os.listdir(folder)):
        p = os.path.join(folder, name)
        if os.path.isfile(os.path.join(p, 'addon.xml')):
            aid, ver, imps = addon_info(p)
            idx[aid] = (ver, p, imps)
    return idx


def wanted(aid):
    return not (KODI_HAS.match(aid) or aid in SKIP or aid in OURS)


def resolve(start, idx, have=()):
    """every add-on that start needs (required imports, recursively) and Kodi does not ship"""
    todo, seen = list(start), []
    while todo:
        aid = todo.pop(0)
        if aid in seen or aid in have or not wanted(aid):
            continue
        if aid not in idx:
            raise SystemExit('dependency %s is not in the official repository' % aid)
        seen.append(aid)
        todo += [i for i, opt in idx[aid][2] if not opt]
    return seen


def newer_official(made, idx):
    """the build's add-ons that Kodi's official repository has in a newer version (18/12): BN Stream carries that
    one, so Kodi installs no update of them at the first start. A new Hebrew language add-on reloads the skin, and a
    reload under an open BN window ended the app in the Android test"""
    out = []
    for aid in sorted(made):
        if aid in OURS or aid not in idx:
            continue
        try:
            if vkey(idx[aid][0]) > vkey(made[aid]):
                out.append(aid)
        except TypeError:           # 1.0+matrix.1 against 1.0.2: not comparable, keep the build's
            continue
    return out


def fetch_dep(aid, idx, out, offline):
    ver, where, _imps = idx[aid]
    dst = os.path.join(out, 'addons', aid)
    if offline:
        copy_addon(where, dst)
        return ver
    url = '%s%s/%s/%s-%s.zip' % (MIRROR, where, aid, aid, ver)
    log('fetching', url)
    data = urllib.request.urlopen(url, timeout=120).read()
    if os.path.isdir(dst):
        shutil.rmtree(dst)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for name in z.namelist():
            if not name.startswith(aid + '/') or '..' in name.split('/'):
                raise SystemExit('%s: unexpected path %s in the zip' % (aid, name))
        z.extractall(os.path.join(out, 'addons'))
    got = addon_info(dst)[1]
    if got != ver:
        raise SystemExit('%s: the zip says %s, the index %s' % (aid, got, ver))
    return ver


def build_zip(ref):
    """the regular app's published build (all its parts joined) as an open ZipFile, or None when ref has none"""
    try:
        info = json.loads(subprocess.check_output(['git', '-C', ROOT, 'show', '%s:build.json' % ref]))
    except (subprocess.CalledProcessError, ValueError):
        return None
    parts = info.get('parts') or [info['url']]
    data = b''.join(subprocess.check_output(['git', '-C', ROOT, 'show', '%s:build/%s' % (ref, u.rsplit('/', 1)[-1])])
                    for u in parts)
    import hashlib
    if info.get('sha256') and hashlib.sha256(data).hexdigest() != info['sha256']:
        raise SystemExit('the published build %s does not match its sha256' % info.get('version'))
    log('build %s: %d parts, %d MB' % (info.get('version'), len(parts), len(data) // 1000000))
    return zipfile.ZipFile(io.BytesIO(data))


def binary_addon(xml):
    """a compiled add-on (one platform's library inside): Kodi's own repository has the right one per device"""
    return bool(re.search(r'library_[a-z_]+=|<platform>(?!all<)', xml))


def build_addons(z, out, made):
    """OUT/addons gets the build's add-ons that BN Stream does not already carry; their required imports"""
    names = [n for n in z.namelist() if not n.endswith('/') and '..' not in n.split('/')]
    by = {}
    for n in names:
        top = n.split('/')
        if top[0] == 'addons' and len(top) > 2:
            by.setdefault(top[1], []).append(n)
    imps = []
    for aid in sorted(by):
        if aid in BUILD_SKIP or aid in made or KODI_HAS.match(aid) or aid in SKIP:
            continue
        if 'addons/%s/addon.xml' % aid not in by[aid]:
            continue
        xml = z.read('addons/%s/addon.xml' % aid).decode('utf-8', 'replace')
        if binary_addon(xml):
            log('skip %s (compiled for one platform)' % aid)
            continue
        dst = os.path.join(out, 'addons', aid)
        if os.path.isdir(dst):
            shutil.rmtree(dst)
        for n in by[aid]:
            if n.lower().endswith(SKIP_EXT) or set(n.split('/')) & SKIP_DIRS:
                continue
            p = os.path.join(out, *n.split('/'))
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, 'wb') as f:
                f.write(z.read(n))
        _id, ver, deps = addon_info(dst)
        made[aid] = ver
        imps += [i for i, opt in deps if not opt]
        log('ok %s %s (from the build)' % (aid, ver))
    return imps


def build_seed(z, out):
    """OUT/seed: the build's first-start settings (addon_data and a few userdata files), laid out as Kodi's profile.
    The values are never printed: the TMDb read token is one of them."""
    d = os.path.join(out, 'seed')
    if os.path.isdir(d):
        shutil.rmtree(d)
    n = 0
    for name in z.namelist():
        top = name.split('/')
        if name.endswith('/') or '..' in top:
            continue
        take = name in SEED_FILES or (top[:2] == ['userdata', 'addon_data'] and len(top) > 3
                                      and top[2] not in BUILD_SKIP and not name.endswith('.db'))
        if not take:
            continue
        p = os.path.join(d, *top[1:])
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, 'wb') as f:
            f.write(z.read(name))
        n += 1
    log('seed: %d settings files' % n)
    return n


def splash(dest):
    """1920x1080 ink picture with the BN logo in the middle (Kodi shows media/splash.jpg while it starts)"""
    from PIL import Image
    img = Image.new('RGB', (1920, 1080), INK)
    logo = Image.open(LOGO).convert('RGBA').resize((360, 360), Image.LANCZOS)
    img.paste(logo, ((1920 - 360) // 2, (1080 - 360) // 2), logo)
    img.save(dest, 'JPEG', quality=92)


def wordmark(dest):
    """media/vendor_logo.png: the logo and "BN Stream" (Estuary-based skins show it at the top of the home, 192x56)"""
    from PIL import Image, ImageDraw, ImageFont
    h = 112
    font = ImageFont.truetype(os.path.join(SRC, 'skin.bnstream', 'fonts', 'Rubik-Bold.ttf'), 60)
    text = 'BN Stream'
    tw = int(ImageDraw.Draw(Image.new('L', (1, 1))).textlength(text, font=font))
    img = Image.new('RGBA', (h + 24 + tw + 4, h), (0, 0, 0, 0))
    logo = Image.open(LOGO).convert('RGBA')
    logo = logo.crop((24, 24, logo.size[0] - 24, logo.size[1] - 24)).resize((h, h), Image.LANCZOS)  # no edge line
    img.paste(logo, (0, 0), logo)      # the logo's own ink is the app's background colour
    ImageDraw.Draw(img).text((h + 24, h // 2), text, font=font, fill=(243, 240, 231, 255), anchor='lm')
    img.save(dest)


def media(out):
    """OUT/media: the files that replace Kodi's own pictures (splash, home logo, window icons)"""
    from PIL import Image
    d = os.path.join(out, 'media')
    os.makedirs(d, exist_ok=True)
    splash(os.path.join(d, 'splash.jpg'))
    wordmark(os.path.join(d, 'vendor_logo.png'))
    logo = Image.open(LOGO).convert('RGBA')
    for n in (16, 32, 48, 120, 256):
        logo.resize((n, n), Image.LANCZOS).save(os.path.join(d, 'icon%dx%d.png' % (n, n)))


def cmd_payload(a):
    out = os.path.abspath(a.out)
    os.makedirs(os.path.join(out, 'addons'), exist_ok=True)
    made = {}
    start = list(EXTRA)
    for aid in OURS:
        src = os.path.join(SRC, aid)
        if not os.path.isfile(os.path.join(src, 'addon.xml')):
            raise SystemExit('missing %s' % src)
        dst = os.path.join(out, 'addons', aid)
        copy_addon(src, dst)
        n = fill_needs(aid, dst, a.published)
        _id, ver, imps = addon_info(dst)
        made[aid] = ver
        start += [i for i, opt in imps if not opt]
        log('ok %s %s%s' % (aid, ver, ' (+%d published files)' % n if n else ''))
    z = build_zip(a.published)
    if z is None:
        raise SystemExit('%s has no published build (build.json): BN Stream would miss the app\'s settings' % a.published)
    with z:
        start += build_addons(z, out, made)
        build_seed(z, out)
    idx = local_index(a.deps) if a.deps else mirror_index()
    for aid in newer_official(made, idx):
        old = made[aid]
        made[aid] = fetch_dep(aid, idx, out, bool(a.deps))
        log('ok %s %s (official repository; the build had %s)' % (aid, made[aid], old))
    for aid in resolve(start, idx, made):
        made[aid] = fetch_dep(aid, idx, out, bool(a.deps))
        log('ok %s %s' % (aid, made[aid]))
    media(out)
    with open(os.path.join(out, 'payload.json'), 'w', encoding='utf-8') as f:
        json.dump({'kodi': '21.3', 'addons': made}, f, indent=1, sort_keys=True)
    log('payload: %d add-ons in %s' % (len(made), out))


# Kodi's own add-ons that BN Stream leaves out: versioncheck asks people to update Kodi (BN Stream ships its own Kodi)
# and runs `uname` in a child process at every start, which on Android forks the whole app (a crash seen in the test)
DROP = ('service.xbmc.versioncheck',)


def patch_manifest(text, ids, drop=DROP):
    for i in drop:
        text = re.sub(r'[ \t]*<addon[^>]*>\s*%s\s*</addon>[ \t]*\n?' % re.escape(i), '', text)
    have = set(re.findall(r'>\s*([^<\s]+)\s*</addon>', text))
    add = ''.join('  <addon optional="true">%s</addon>\n' % i for i in ids if i not in have)
    if '</addons>' not in text:
        raise SystemExit('addon-manifest.xml has no </addons>')
    return text.replace('</addons>', add + '</addons>', 1)


def patch_defaults(text, pairs=DEFAULTS):
    for sid, val in pairs:
        rx = re.compile(r'(<setting id="%s"[^>]*>.*?<default>)[^<]*(</default>)' % re.escape(sid), re.S)
        text, n = rx.subn(lambda m: m.group(1) + val + m.group(2), text, 1)
        if n != 1:
            raise SystemExit('settings.xml: no <default> for %s' % sid)
    return text


def rw(path, fn):
    with open(path, encoding='utf-8', newline='') as f:
        s = f.read()
    t = fn(s)
    with open(path, 'w', encoding='utf-8', newline='') as f:
        f.write(t)
    return s != t


def cmd_apply(a):
    root, pay = os.path.abspath(a.kodi_root), os.path.abspath(a.payload)
    for rel in ('addons', 'system/addon-manifest.xml', 'system/settings/settings.xml'):
        if not os.path.exists(os.path.join(root, rel)):
            raise SystemExit('%s is not a Kodi folder (no %s)' % (root, rel))
    with open(os.path.join(pay, 'payload.json'), encoding='utf-8') as f:
        ids = sorted(json.load(f)['addons'])
    for aid in ids:
        copy_addon(os.path.join(pay, 'addons', aid), os.path.join(root, 'addons', aid))
    for aid in DROP:
        if os.path.isdir(os.path.join(root, 'addons', aid)):
            shutil.rmtree(os.path.join(root, 'addons', aid))
    rw(os.path.join(root, 'system', 'addon-manifest.xml'), lambda s: patch_manifest(s, ids))
    rw(os.path.join(root, 'system', 'settings', 'settings.xml'), patch_defaults)
    media = os.path.join(root, 'media')
    os.makedirs(media, exist_ok=True)
    # Kodi takes splash.jpg before splash.png: drop both, then ours
    for old in ('splash.jpg', 'splash.png'):
        if os.path.exists(os.path.join(media, old)):
            os.remove(os.path.join(media, old))
    for name in sorted(os.listdir(os.path.join(pay, 'media'))):
        shutil.copyfile(os.path.join(pay, 'media', name), os.path.join(media, name))
    # the regular app's first-start settings: plugin.video.nova (resources/lib/bnseed.py) puts them in the profile
    seed = os.path.join(root, 'system', 'bn_seed')
    if os.path.isdir(seed):
        shutil.rmtree(seed)
    if os.path.isdir(os.path.join(pay, 'seed')):
        shutil.copytree(os.path.join(pay, 'seed'), seed)
    log('applied %d add-ons to %s' % (len(ids), root))


def cmd_icons(a):
    from PIL import Image
    out = os.path.abspath(a.out)
    os.makedirs(out, exist_ok=True)
    logo = Image.open(LOGO).convert('RGBA')
    for n in (16, 32, 48, 64, 72, 96, 128, 144, 180, 192, 256, 432, 512, 1024):
        logo.resize((n, n), Image.LANCZOS).save(os.path.join(out, 'icon-%d.png' % n))
    logo.save(os.path.join(out, 'bnstream.ico'), sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    logo.save(os.path.join(out, 'bnstream.icns'))
    log('icons in', out)


BUNDLE_ID = 'io.github.bennymat93.bnstream'
APP_NAME = 'BN Stream'


def repaint_pngs(folder, names):
    """replace each PNG in names with the BN logo at the same size"""
    from PIL import Image
    logo = Image.open(LOGO).convert('RGBA')
    n = 0
    for name in names:
        p = os.path.join(folder, name)
        with Image.open(p) as old:
            size = old.size
        if os.path.basename(name).startswith('banner'):   # Android TV banner: logo and name on ink
            img = Image.new('RGBA', size, INK + (255,))
            tmp = os.path.join(os.path.dirname(p), '.wordmark.png')
            wordmark(tmp)
            with Image.open(tmp) as wm:
                w = Image.new('RGBA', wm.size, INK + (255,))
                w.alpha_composite(wm.convert('RGBA'))     # flatten first: resizing alpha leaves a seam
            os.remove(tmp)
            scale = min(size[0] * 0.8 / w.size[0], size[1] * 0.5 / w.size[1])
            w = w.resize((max(1, int(w.size[0] * scale)), max(1, int(w.size[1] * scale))), Image.LANCZOS)
            img.paste(w, ((size[0] - w.size[0]) // 2, (size[1] - w.size[1]) // 2))
        elif size[0] == size[1]:
            img = logo.resize(size, Image.LANCZOS)
        else:                                   # a launch picture: the logo on ink, like the splash
            img = Image.new('RGBA', size, INK + (255,))
            side = min(size) * 2 // 5
            img.paste(logo.resize((side, side), Image.LANCZOS), ((size[0] - side) // 2, (size[1] - side) // 2))
        img.save(p)
        n += 1
    return n


def cmd_repaint(a):
    """every launcher icon and TV banner under DIR (an unpacked Android app's res/) gets the BN logo"""
    names = []
    for dp, _dn, fn in os.walk(a.dir):
        for f in fn:
            if re.match(r'(ic_launcher|banner)[^/]*\.png$', f):
                names.append(os.path.relpath(os.path.join(dp, f), a.dir))
    log('repainted %d pictures in %s' % (repaint_pngs(a.dir, sorted(names)), a.dir))


def strip_foreign(app):
    """Android (ELF) and Windows (PE) libraries in add-ons have no use on iPhone/iPad, and signing tools try to sign
    every .so/.dll/.dylib they find and stop at one that isn't an Apple binary: they are left out of the IPA"""
    gone = []
    for dp, _dn, fn in os.walk(app):
        for x in fn:
            p = os.path.join(dp, x)
            if os.path.islink(p) or not re.search(r'\.(so|dll|dylib|exe)(\.\d+)*$', x):
                continue
            with open(p, 'rb') as f:
                head = f.read(4)
            if head[:4] == b'\x7fELF' or head[:2] == b'MZ':
                os.remove(p)
                gone.append(os.path.relpath(p, app))
    return gone


def ascii_names(app):
    """signing tools (Sideloadly, on-device signers) fail on non-ASCII file names inside the app: the radio pictures
    get ASCII names (their index.json follows); any other such name stops the build"""
    import hashlib
    n = 0
    for dp, _dn, fn in os.walk(app):
        if 'index.json' in fn and os.path.basename(dp) == 'radio':
            idx = os.path.join(dp, 'index.json')
            with open(idx, encoding='utf-8') as f:
                m = json.load(f)
            for k, v in list(m.items()):
                if v and not v.isascii():
                    new = 'r-%s%s' % (hashlib.sha1(v.encode('utf-8')).hexdigest()[:12], os.path.splitext(v)[1])
                    if os.path.exists(os.path.join(dp, v)):
                        os.rename(os.path.join(dp, v), os.path.join(dp, new))
                        n += 1
                    m[k] = new
            with open(idx, 'w', encoding='utf-8') as f:
                json.dump(m, f, ensure_ascii=False, indent=0)
    left = [os.path.relpath(os.path.join(dp, x), app) for dp, dn, fn in os.walk(app) for x in dn + fn if not x.isascii()]
    if left:
        raise SystemExit('non-ASCII file names left in the app: %s' % ', '.join(left[:10]))
    return n


def cmd_ios(a):
    """Kodi's iPhone/iPad app (an unsigned IPA) turned into BN Stream: payload in AppData/AppHome, own bundle id
    (installs beside Kodi, its own data), name and icons. Stays unsigned: it is signed at install (Sideloadly)."""
    import plistlib
    import tempfile
    work = tempfile.mkdtemp(prefix='bnios-')
    subprocess.check_call(['unzip', '-q', os.path.abspath(a.ipa), '-d', work])
    apps = [d for d in os.listdir(os.path.join(work, 'Payload')) if d.endswith('.app')]
    if len(apps) != 1:
        raise SystemExit('expected one .app in the IPA, found %s' % apps)
    app = os.path.join(work, 'Payload', apps[0])
    a.kodi_root = os.path.join(app, 'AppData', 'AppHome')
    cmd_apply(a)
    log('ASCII names for signing: %d files' % ascii_names(app))
    gone = strip_foreign(app)
    log('left out %d Android/Windows libraries: %s' % (len(gone), ', '.join(gone)))
    pl = os.path.join(app, 'Info.plist')
    with open(pl, 'rb') as f:
        info = plistlib.load(f)
    fmt = plistlib.FMT_BINARY if open(pl, 'rb').read(6) == b'bplist' else plistlib.FMT_XML
    info['CFBundleIdentifier'] = BUNDLE_ID
    info['CFBundleName'] = APP_NAME
    info['CFBundleDisplayName'] = APP_NAME
    with open(pl, 'wb') as f:
        plistlib.dump(info, f, fmt=fmt)
    icons = sorted(n for n in os.listdir(app) if re.match(r'AppIcon.*\.png$', n))
    launch = [n for n in os.listdir(app) if n == 'applaunch_screen.png']
    log('icons repainted: %d' % repaint_pngs(app, icons + launch))
    for gone in ('_CodeSignature', 'embedded.mobileprovision'):
        g = os.path.join(app, gone)
        if os.path.isdir(g):
            shutil.rmtree(g)
        elif os.path.exists(g):
            os.remove(g)
    out = os.path.abspath(a.out)
    if os.path.exists(out):
        os.remove(out)
    subprocess.check_call(['zip', '-qry9', out, 'Payload'], cwd=work)
    shutil.rmtree(work)
    log('ios: %s (%s, %s)' % (out, BUNDLE_ID, APP_NAME))


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    sub = p.add_subparsers(dest='cmd')
    s = sub.add_parser('payload')
    s.add_argument('out')
    s.add_argument('--published', default='origin/gh-pages')
    s.add_argument('--deps', help='folder of installed add-ons to take the dependencies from (no network)')
    s = sub.add_parser('apply')
    s.add_argument('kodi_root')
    s.add_argument('payload')
    s = sub.add_parser('ios')
    s.add_argument('ipa')
    s.add_argument('payload')
    s.add_argument('out')
    s = sub.add_parser('repaint')
    s.add_argument('dir')
    s = sub.add_parser('icons')
    s.add_argument('out')
    a = p.parse_args(argv)
    if a.cmd == 'payload':
        cmd_payload(a)
    elif a.cmd == 'apply':
        cmd_apply(a)
    elif a.cmd == 'ios':
        cmd_ios(a)
    elif a.cmd == 'repaint':
        cmd_repaint(a)
    elif a.cmd == 'icons':
        cmd_icons(a)
    else:
        p.print_help()
        return 2
    return 0


if __name__ == '__main__':
    sys.exit(main())
