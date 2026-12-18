# -*- coding: utf-8 -*-
"""TeleNova packaging (run from anywhere):  python src/tools/package.py <staged-build-dir>

1. zips src/plugin.video.nova and src/plugin.video.telescope into repo/<id>/<id>-<version>.zip (old zips removed)
2. rewrites their blocks in repo/addons.xml (+ addons.xml.md5), LF line ends
3. zips the staged Kodi home folder into build/TeleNova-<version>.zip.partN (parts under 95 MB) and writes build.json
"""
import hashlib
import json
import os
import re
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, 'src')
SITE = 'https://bennymat93.github.io/TeleNova/'
ADDONS = ['plugin.video.nova', 'plugin.video.telescope', 'plugin.program.novawizard', 'repository.telenova',
          'resource.uisounds.nova']   # 11.14.1: the sounds add-on shares the version (owner: one version, one name)
ASSET_ADDONS = ADDONS
PART = 95 * 1024 * 1024
# files outside git that every packaged add-on must carry (a clean worktree does not have them)
NEEDS = {'plugin.video.nova': ('resources/build.nvp', 'resources/gdrive_client.json', 'resources/media/fanart.jpg',
                               'resources/media/cats', 'resources/media/flags', 'resources/media/radio',
                               'resources/media/channels')}
SKIP_DIRS = {'__pycache__'}
SKIP_EXT = ('.pyc', '.pyo', '.bak')
FIXED = (2026, 1, 1, 0, 0, 0)          # fixed timestamps: the same input gives the same zip


def files_of(base):
    for dp, dn, fn in os.walk(base):
        dn[:] = sorted(d for d in dn if d not in SKIP_DIRS)
        for f in sorted(fn):
            if not f.lower().endswith(SKIP_EXT):
                yield os.path.join(dp, f)


def zip_dir(base, dest, prefix=''):
    with zipfile.ZipFile(dest, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for p in files_of(base):
            arc = prefix + os.path.relpath(p, base).replace(os.sep, '/')
            info = zipfile.ZipInfo(arc, FIXED)
            info.compress_type = zipfile.ZIP_STORED if p.lower().endswith(('.jpg', '.png', '.nvp', '.zip')) \
                else zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            with open(p, 'rb') as f:
                z.writestr(info, f.read())


def sync_help():
    """v8: the web help topics (web/data/help/<lang>.json) ship inside plugin.video.nova (resources/help/web/) so
    the Kodi "?" (bnhelp.py) shows the full topics on every device, not only next to a repo checkout."""
    import shutil
    src = os.path.join(ROOT, 'web', 'data', 'help')
    dst = os.path.join(SRC, 'plugin.video.nova', 'resources', 'help', 'web')
    if not os.path.isdir(src):
        return
    if not os.path.isdir(dst):
        os.makedirs(dst)
    for lang in ('he', 'en', 'ru'):
        p = os.path.join(src, '%s.json' % lang)
        if os.path.isfile(p):
            with open(p, encoding='utf-8') as f:
                json.load(f)                    # refuse to ship a broken file
            shutil.copyfile(p, os.path.join(dst, '%s.json' % lang))


def addon_xml(aid):
    with open(os.path.join(SRC, aid, 'addon.xml'), encoding='utf-8') as f:
        text = f.read().replace('\r\n', '\n')
    text = re.sub(r'^\s*<\?xml[^>]*\?>\s*', '', text).strip()
    return text, re.search(r'<addon[^>]*\bversion="([^"]+)"', text).group(1)


def sync_assets(aid, out=None):
    """Kodi's add-on browser shows an add-on that is not installed yet with repo/<id>/<path of <icon> / <fanart>>.
    Those copies were never refreshed (the V3.0 art stayed there, and TeleScope's resources/icon.png did not exist):
    copy what addon.xml names, next to the zip."""
    import shutil
    text, _ver = addon_xml(aid)
    folder = out or os.path.join(ROOT, 'repo', aid)
    rels = re.findall(r'<(?:icon|fanart)>\s*([^<]+?)\s*</(?:icon|fanart)>', text) or ['icon.png', 'fanart.jpg']
    done = []
    for rel in rels:
        src = os.path.join(SRC, aid, *rel.split('/'))
        if not os.path.isfile(src):
            continue
        dst = os.path.join(folder, *rel.split('/'))
        if not os.path.isdir(os.path.dirname(dst)):
            os.makedirs(os.path.dirname(dst))
        shutil.copyfile(src, dst)
        done.append(rel)
    return done


def check_xml(stage):
    """V10: one broken XML file can stop a skin, a settings window or an add-on: refuse to package it"""
    import xml.etree.ElementTree as ET
    bad = []
    for p in files_of(stage):
        if p.lower().endswith('.xml'):
            try:
                ET.parse(p)
            except ET.ParseError as e:
                bad.append('%s: %s' % (os.path.relpath(p, stage), e))
    if bad:
        raise SystemExit('invalid XML in the build:\n' + '\n'.join(bad))


def old_kodi(out):
    """repo/old: what the repository shows on Kodi 17 / 18 - one notice add-on that runs on Python 2"""
    aid = 'script.telenova.oldkodi'
    text, ver = addon_xml(aid)
    folder = os.path.join(out, aid)
    if not os.path.isdir(folder):
        os.makedirs(folder)
    zip_dir(os.path.join(SRC, aid), os.path.join(folder, '%s-%s.zip' % (aid, ver)), aid + '/')
    sync_assets(aid, folder)
    xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<addons>\n%s\n</addons>\n' % text
    with open(os.path.join(out, 'addons.xml'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(xml)
    with open(os.path.join(out, 'addons.xml.md5'), 'w', newline='\n') as f:
        f.write(hashlib.md5(xml.encode('utf-8')).hexdigest())


def main():
    if len(sys.argv) > 1 and sys.argv[1] == '--help-only':
        sync_help()
        return
    if len(sys.argv) > 1 and sys.argv[1] == '--assets-only':
        for aid in ASSET_ADDONS:
            print(aid, sync_assets(aid))
        aid = 'script.telenova.oldkodi'
        print(aid, sync_assets(aid, os.path.join(ROOT, 'repo', 'old', aid)))
        return
    sync_help()
    stage = sys.argv[1]
    check_xml(stage)
    import subprocess
    if subprocess.call([sys.executable, os.path.join(SRC, 'qa', 't_kodi_compat.py'), stage]):
        raise SystemExit('t_kodi_compat failed: nothing was packaged')
    old_kodi(os.path.join(ROOT, 'repo', 'old'))
    index = os.path.join(ROOT, 'repo', 'addons.xml')
    with open(index, encoding='utf-8') as f:
        xml = f.read().replace('\r\n', '\n')
    version = ''
    for aid in ADDONS:
        text, ver = addon_xml(aid)
        version = version or ver
        folder = os.path.join(ROOT, 'repo', aid)
        # 9.7.6 was packaged from a clean worktree: the add-on zip lost resources/media, build.nvp and
        # gdrive_client.json (files that are not in git), 343 files instead of 856. Refuse a zip that shrank.
        had = 0
        for old in os.listdir(folder):
            if old.endswith('.zip'):
                try:
                    with zipfile.ZipFile(os.path.join(folder, old)) as z:
                        had = max(had, len(z.namelist()))
                except (OSError, zipfile.BadZipFile):
                    pass
        need = [r for r in NEEDS.get(aid, ()) if not os.path.exists(os.path.join(SRC, aid, r))]
        now = sum(1 for _ in files_of(os.path.join(SRC, aid)))
        if need or (now < had * 0.8 and '--allow-shrink' not in sys.argv):
            raise SystemExit('%s is incomplete in %s: missing %s; %d files, the published zip has %d. Package from the '
                             'main checkout (it holds the files that are not in git). Nothing was changed for this '
                             'add-on.' % (aid, SRC, ', '.join(need) or 'nothing by name', now, had))
        for old in os.listdir(folder):
            if old.endswith('.zip'):
                os.remove(os.path.join(folder, old))
        dest = os.path.join(folder, '%s-%s.zip' % (aid, ver))
        zip_dir(os.path.join(SRC, aid), dest, aid + '/')
        sync_assets(aid)
        rx = re.compile(r'<addon id="%s".*?</addon>' % re.escape(aid), re.S)
        if not rx.search(xml):
            raise SystemExit('%s not in addons.xml' % aid)
        xml = rx.sub(lambda m: text, xml, 1)
        print('%s %s: %.1f MB' % (aid, ver, os.path.getsize(dest) / 1e6))
        if aid == 'repository.telenova':        # the zip people install first sits at the site's root as well
            import shutil
            shutil.copyfile(dest, os.path.join(ROOT, os.path.basename(dest)))
    sync_assets('resource.uisounds.nova')      # 11.14.1: also zipped with the others (ADDONS)
    with open(index, 'w', encoding='utf-8', newline='\n') as f:
        f.write(xml)
    with open(index + '.md5', 'w', newline='\n') as f:
        f.write(hashlib.md5(xml.encode('utf-8')).hexdigest())

    whole = os.path.join(ROOT, 'build', 'TeleNova-%s.zip' % version)
    for old in os.listdir(os.path.dirname(whole)):
        os.remove(os.path.join(os.path.dirname(whole), old))
    zip_dir(stage, whole)
    size, sha, parts = os.path.getsize(whole), hashlib.sha256(), []
    with open(whole, 'rb') as f:
        n = 0
        while True:
            chunk = f.read(PART)
            if not chunk:
                break
            sha.update(chunk)
            name = '%s.part%d' % (os.path.basename(whole), n)
            with open(os.path.join(os.path.dirname(whole), name), 'wb') as out:
                out.write(chunk)
            parts.append(SITE + 'build/' + name)
            n += 1
    os.remove(whole)
    info = {'name': 'TeleNova', 'version': version, 'kodi': '21', 'kodi_min': 21, 'kodi_max': 22,
            'unpacked': sum(os.path.getsize(p) for p in files_of(stage)), 'parts': parts, 'url': parts[0], 'size': size,
            'sha256': sha.hexdigest()}
    with open(os.path.join(ROOT, 'build.json'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(json.dumps(info, indent=1) + '\n')
    print('build %s: %.1f MB in %d part(s), sha256 %s' % (version, size / 1e6, len(parts), sha.hexdigest()))


if __name__ == '__main__':
    main()
