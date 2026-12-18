# -*- coding: utf-8 -*-
"""One version number for the whole repository:  python src/tools/bump.py 4.0.3 ["news line for the engine"]
Rewrites the four addon.xml files, the build marker in Clean-Build.ps1, the README table, the links to the
repository zip (index.html, web/app.js, README) and the web version (web/version.js: self.WEB_VERSION, which also
names the service-worker cache, so every installed copy refreshes). bump.py is the single writer of all of them;
src/qa/t_bump.py checks it against a temp copy.

As a module: bump(root, new, news='') - the test runs it on a copy of the tree. Python 3.8 syntax."""
import io, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ADDONS = ('plugin.video.nova', 'plugin.video.telescope', 'plugin.program.novawizard', 'repository.telenova',
          'resource.uisounds.nova', 'skin.bnstream')
VERSION_RX = re.compile(r'^\d+\.\d+\.\d+$')
ZIP_RX = r'repository\.telenova-\d+\.\d+\.\d+\.zip'
# web/version.js: the one line the page and the service worker read
WEB_RX = re.compile(r"""(self\.WEB_VERSION\s*=\s*)(['"])[^'"]*\2""")


def _edit(root, rel, fn, log):
    p = os.path.join(root, rel)
    if not os.path.isfile(p):
        log('!! missing %s' % rel)
        return False
    s = io.open(p, encoding='utf-8', newline='').read()
    t = fn(s)
    if t == s:
        log('!! unchanged %s' % rel)
        return False
    io.open(p, 'w', encoding='utf-8', newline='').write(t)
    log('ok %s' % rel)
    return True


def web_version(s, new):
    """web/version.js text with self.WEB_VERSION set to new (quotes kept); unchanged text when the line is absent."""
    return WEB_RX.sub(lambda m: '%s%s%s%s' % (m.group(1), m.group(2), new, m.group(2)), s, 1)


def bump(root, new, news='', log=print):
    """Write version `new` everywhere under `root`. Returns the list of files that changed."""
    if not VERSION_RX.match(new or ''):
        raise ValueError('version must be X.Y.Z, got %r' % (new,))
    changed = []

    def edit(rel, fn):
        if _edit(root, rel, fn, log):
            changed.append(rel.replace('\\', '/'))

    for a in ADDONS:
        def f(s, a=a):
            s = re.sub(r'(<addon id="%s"[^>]*\bversion=")[^"]+' % re.escape(a), r'\g<1>' + new, s, 1)
            if news and a == 'plugin.video.telescope':
                s = s.replace('<news>', '<news>%s - %s ' % (new, news), 1)
            return s
        edit(os.path.join('src', a, 'addon.xml'), f)
    edit(os.path.join('src', 'qa', 'Clean-Build.ps1'),
         lambda s: re.sub(r'"TeleNova \d+\.\d+\.\d+`n"', '"TeleNova %s`n"' % new, s))
    edit('README.md', lambda s: re.sub(ZIP_RX, 'repository.telenova-%s.zip' % new,
                                       re.sub(r'(\| `(?:plugin\.video\.nova|plugin\.video\.telescope|plugin\.program\.novawizard|'
                                              r'repository\.telenova|resource\.uisounds\.nova)`[^|]*\| )\d+\.\d+\.\d+', r'\g<1>' + new, s)))
    for rel in ('index.html', os.path.join('web', 'app.js')):
        edit(rel, lambda s: re.sub(ZIP_RX, 'repository.telenova-%s.zip' % new, s))
    edit(os.path.join('web', 'version.js'), lambda s: web_version(s, new))
    # the root keeps the first zip people installed (old links) and the current one only
    for f in sorted(os.listdir(root)):
        m = re.match(r'repository\.telenova-(\d+\.\d+\.\d+)\.zip$', f)
        if m and m.group(1) not in (new, '3.1.0'):
            os.remove(os.path.join(root, f))
            log('removed %s' % f)
    return changed


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    try:
        bump(ROOT, sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else '')
    except ValueError as e:
        sys.exit(str(e))
