# -*- coding: utf-8 -*-
"""branding.splash(): the Kav start screen replaces our own old splash (known by size), never somebody else's;
   the repository folder shows every add-on with its current icon and fanart.
   python src/qa/t_branding.py"""
import ast
import os
import shutil
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(os.path.dirname(HERE), 'plugin.video.nova', 'resources', 'lib', 'branding.py')


def load(media, home):
    tree = ast.parse(open(SRC, encoding='utf-8').read(), SRC, feature_version=(3, 8))
    keep = [n for n in tree.body if (isinstance(n, ast.FunctionDef) and n.name == 'splash') or
            (isinstance(n, ast.Assign) and getattr(n.targets[0], 'id', '') == 'OLD_SPLASH')]
    assert len(keep) == 2, 'splash() and OLD_SPLASH not found'

    class Vfs(object):
        @staticmethod
        def translatePath(p):
            return os.path.join(home, 'media') if p == 'special://home/media' else p
    ns = {'os': os, 'shutil': shutil, 'xbmcvfs': Vfs, 'MEDIA': media}
    exec(compile(ast.Module(body=keep, type_ignores=[]), SRC, 'exec'), ns)
    return ns


def main():
    tmp = tempfile.mkdtemp(prefix='bn_brand_')
    fails = []

    def ok(cond, what):
        print(('ok   ' if cond else 'FAIL ') + what)
        if not cond:
            fails.append(what)
    try:
        media, home = os.path.join(tmp, 'addon_media'), os.path.join(tmp, 'home')
        os.makedirs(media)
        new = b'KAV' * 5000
        open(os.path.join(media, 'bn_splash.jpg'), 'wb').write(new)
        ns = load(media, home)
        target = os.path.join(home, 'media', 'splash.jpg')
        read = lambda: open(target, 'rb').read()
        ns['splash']()
        ok(os.path.isfile(target) and read() == new, 'no splash yet: ours is written')
        for size in ns['OLD_SPLASH']:
            open(target, 'wb').write(b'o' * size)
            open(os.path.join(home, 'media', 'splash.png'), 'wb').write(b'old png')
            ns['splash']()
            ok(read() == new, 'old BN splash of %d bytes is replaced' % size)
            png = os.path.join(home, 'media', 'splash.png')
            ok(not os.path.exists(png) or open(png, 'rb').read() != b'old png', 'the old splash.png does not stay')
        open(target, 'wb').write(b'x' * 12345)
        ns['splash']()
        ok(read() == b'x' * 12345, 'a splash that is not ours is left alone')
        os.remove(os.path.join(media, 'bn_splash.jpg'))
        ns['splash']()
        ok(read() == b'x' * 12345, 'no source file: nothing happens, no error')
        ok(len(new) not in ns['OLD_SPLASH'], 'test data is not an old size')
        real = os.path.join(os.path.dirname(os.path.dirname(SRC)), 'media', 'bn_splash.jpg')
        if os.path.isfile(real):          # outside git: only where the main checkout has it
            ok(os.path.getsize(real) not in ns['OLD_SPLASH'], 'the shipped bn_splash.jpg is the new one')
        # what Kodi's add-on browser shows before an install: repo/<id>/<icon | fanart path> = the add-on's own file
        import re
        root = os.path.dirname(os.path.dirname(HERE))
        for aid in ('plugin.video.nova', 'plugin.video.telescope', 'plugin.program.novawizard', 'repository.telenova',
                    'resource.uisounds.nova'):
            xml = open(os.path.join(root, 'src', aid, 'addon.xml'), encoding='utf-8').read()
            for rel in re.findall(r'<(?:icon|fanart)>\s*([^<]+?)\s*</(?:icon|fanart)>', xml):
                a, b = os.path.join(root, 'src', aid, *rel.split('/')), os.path.join(root, 'repo', aid, *rel.split('/'))
                same = os.path.isfile(a) and os.path.isfile(b) and open(a, 'rb').read() == open(b, 'rb').read()
                ok(same, 'repo/%s/%s is the current file of the add-on (python src/tools/package.py --assets-only)' % (aid, rel))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print('t_branding: %s' % ('%d FAILED' % len(fails) if fails else 'OK'))
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(main())
