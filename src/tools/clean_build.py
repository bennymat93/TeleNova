#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Python twin of Clean-Build.ps1 (TeleNova 4.0 clean-up of a Kodi home folder / staging copy).

PowerShell gets stuck on this PC (every invocation hangs), so the release recipe runs this instead:
    python src/tools/clean_build.py --root <stage> --src <repo>/src
It does exactly the same steps as src/qa/Clean-Build.ps1 (same files removed/written, byte for byte, same
console lines), reading the build version from the hub's addon.xml instead of a hard-coded string, so it never
goes stale after bump.py.  src/qa/t_clean_build.py compares both on a scratch copy.
"""
import argparse
import os
import re
import shutil
import stat
import subprocess
import sys
import xml.etree.ElementTree as ET

ADDONS_UNUSED = [
    'skin.estuary',
    'script.module.beautifulsoup4', 'script.module.soupsieve', 'script.module.dateutil', 'script.module.future',
    'script.module.html5lib', 'script.module.kodi-six', 'script.module.routing', 'script.module.six',
    'script.module.webencodings',
    'metadata.album.universal', 'metadata.artists.universal', 'metadata.common.fanart.tv',
    'metadata.generic.albums',
]
LEFTOVERS = [
    'wizard', 'media/wizard_assets', 'media/builds_favourites_xml', 'media/build_icons/POV',
    'media/build_icons/Speed_Test', 'media/build_icons/Wizard', 'media/build_icons/Order_Favorites',
    'media/build_icons/Twilight', 'userdata/addon_data/skin.estuary',
]
UPDATED = ['plugin.video.nova', 'plugin.video.telescope', 'plugin.program.novawizard', 'repository.telenova']
FAV_RX = re.compile(
    r'[ \t]*<favourite\b[^>]*>[^<]*(?:plugin\.video\.pov|kodipovilai|kodipovilwizard|plugin\.video\.otaku|orderfavourites)[^<]*</favourite>\r?\n?')


def _dir_bytes(root):
    total = 0
    for dp, _dn, fn in os.walk(root):
        for f in fn:
            try:
                total += os.path.getsize(os.path.join(dp, f))
            except OSError:
                pass
    return total


def _writable(fn, path, _exc):
    os.chmod(path, stat.S_IWRITE)   # Remove-Item -Force also removes read-only files
    fn(path)


def _rm(p):
    if os.path.isdir(p) and not os.path.islink(p):
        shutil.rmtree(p, onerror=_writable)   # a failure stops the build ($ErrorActionPreference = 'Stop'), no half-removed add-on
    elif os.path.lexists(p):
        try:
            os.remove(p)
        except PermissionError:
            _writable(os.remove, p, None)


def _rmtree_by_name(root, name, files_only=False, dirs_only=False):
    for dp, dn, fn in os.walk(root, topdown=False):
        if not dirs_only:
            for f in fn:
                if f == name or (name.startswith('*') and f.endswith(name[1:])):
                    _rm(os.path.join(dp, f))
        if not files_only:
            for d in dn:
                if d == name:
                    _rm(os.path.join(dp, d))


def _addon_names(addons_dir):
    out = []
    if os.path.isdir(addons_dir):
        for d in sorted(os.listdir(addons_dir), key=lambda n: n.lower()):  # PowerShell Sort-Object is case-insensitive
            if os.path.isfile(os.path.join(addons_dir, d, 'addon.xml')):
                out.append(d)
    return out


def _build_version(src):
    xml = os.path.join(src, 'plugin.video.nova', 'addon.xml')
    try:
        m = re.search(r'<addon id="plugin\.video\.nova"[^>]*\bversion="([0-9.]+)"', open(xml, encoding='utf-8').read())
        return m.group(1) if m else '0.0.0'
    except OSError:
        return '0.0.0'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', required=True, help='Kodi home folder / staging copy to clean')
    ap.add_argument('--src', required=True, help='<repo>/src (holds the updated add-ons)')
    a = ap.parse_args()
    root, src = os.path.abspath(a.root), os.path.abspath(a.src)
    before = _dir_bytes(root)
    enc = 'utf-8'

    # 1. add-ons nothing in the build uses
    for name in ADDONS_UNUSED:
        p = os.path.join(root, 'addons', name)
        if os.path.exists(p):
            _rm(p); print('removed addon', name)

    # 2. leftovers of the old POV wizard / build
    for rel in LEFTOVERS:
        p = os.path.join(root, *rel.split('/'))
        if os.path.exists(p):
            _rm(p); print('removed', rel)
    addons = os.path.join(root, 'addons')
    _rmtree_by_name(addons, '*.pre-telenova', files_only=True)
    _rmtree_by_name(addons, '__pycache__', dirs_only=True)

    # 3. favourites: drop entries whose add-on is gone
    fav = os.path.join(root, 'userdata', 'favourites.xml')
    if os.path.isfile(fav):
        t = open(fav, encoding='utf-8-sig', newline='').read()   # keep CRLF; ReadAllText drops a BOM
        t2 = FAV_RX.sub('', t)
        if t2 != t:
            open(fav, 'w', encoding=enc, newline='').write(t2); print('favourites cleaned')
        ET.fromstring(t2.encode('utf-8'))   # [xml]$null = $t2: the cleaned file must still be well-formed

    # 3b. the build's add-on list, written into the source before the add-ons are copied
    open(os.path.join(src, 'plugin.video.nova', 'resources', 'build_addons.txt'), 'w', encoding=enc, newline='').write(
        '\n'.join(_addon_names(addons)) + '\n')

    # 4. the updated add-ons
    for name in UPDATED:
        dst = os.path.join(root, 'addons', name)
        if not os.path.exists(dst):   # Remove-Item -ErrorAction Stop fails on a missing target
            raise SystemExit('stage has no addons/%s to replace' % name)
        _rm(dst)
        shutil.copytree(os.path.join(src, name), dst)
        _rmtree_by_name(dst, '__pycache__', dirs_only=True)
        print('updated', name)
    ver = _build_version(src)
    open(os.path.join(root, 'userdata', 'novatv_build.txt'), 'w', encoding=enc, newline='').write('TeleNova %s\n' % ver)

    # 4a. the build's start screen = the add-on's current splash (the stage carried the old one from build to build)
    sp = os.path.join(src, 'plugin.video.nova', 'resources', 'media', 'bn_splash.jpg')
    if os.path.isfile(sp):
        os.makedirs(os.path.join(root, 'media'), exist_ok=True)
        shutil.copyfile(sp, os.path.join(root, 'media', 'splash.jpg'))
        _rm(os.path.join(root, 'media', 'splash.png'))
        print('splash updated')

    # 4b. which add-ons the build ships
    open(os.path.join(root, 'userdata', 'novatv_addons.txt'), 'w', encoding=enc, newline='').write(
        '\n'.join(_addon_names(addons)) + '\n')

    # 5. patch the skin and All_Subs in the staged copy (same as the service does on updating boxes)
    env = dict(os.environ, TN_ROOT=root, TN_SRC=src)
    patch = (
        "import os, sys; sys.path.insert(0, os.path.join(os.environ['TN_SRC'], 'plugin.video.nova', 'resources', 'lib')); "
        "import depov, subspatch, skinpatch, idanpatch; r = os.environ['TN_ROOT']; x = os.path.join(r, 'addons', 'skin.fentastic', 'xml'); "
        "print('skin 3.3 patch:', depov.patch_skin33(x), '| AI button:', skinpatch.apply(x), '| paste:', skinpatch.keyboard_buttons(x), "
        "'| suggestions:', skinpatch.keyboard_complete(x), '| views:', skinpatch.default_views(x), '| notification:', skinpatch.notification(x), "
        "'| home layout:', skinpatch.home_layout(x), '| All_Subs guards:', subspatch.apply(os.path.join(r, 'addons', 'service.subtitles.All_Subs')), "
        "'| Idan+ fixes:', idanpatch.apply(os.path.join(r, 'addons', 'plugin.video.idanplus')))")
    subprocess.run([sys.executable, '-c', patch], env=env, check=True)
    _rmtree_by_name(addons, '*.pre-telenova33', files_only=True)

    after = _dir_bytes(root)
    print('size: {:,.1f} MB -> {:,.1f} MB'.format(before / 1048576, after / 1048576))


if __name__ == '__main__':
    main()
