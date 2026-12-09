# -*- coding: utf-8 -*-
"""V10 phase 0: static size numbers of the repository (read-only).   python src/qa/v10/sizes.py [--json out.json]

Prints: web/ bytes (raw + gzip -9) per group, the scripts index.html loads eagerly, the service worker precache set,
the Kodi add-on zips (size, files, biggest folders inside), the build parts, Python modules / lines per package.
Nothing is written into the repository (only the optional --json path)."""
import gzip
import io
import json
import os
import re
import sys
import zipfile
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
WEB = os.path.join(ROOT, 'web')
out = {}


def gz(b):
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode='wb', compresslevel=9, mtime=0) as f:
        f.write(b)
    return len(buf.getvalue())


def stat(paths):
    raw = g = 0
    for p in paths:
        with open(p, 'rb') as f:
            b = f.read()
        raw += len(b)
        g += gz(b)
    return {'files': len(paths), 'raw': raw, 'gzip': g}


def lines(p):
    with open(p, 'rb') as f:
        return f.read().count(b'\n')


# ------------------------------------------------------------------ web
idx = open(os.path.join(WEB, 'index.html'), encoding='utf-8').read()
eager = re.findall(r'<script src="([^"]+)"', idx)
css_eager = re.findall(r'<link rel="stylesheet" href="([^"]+)"', idx)
top_js = sorted(f for f in os.listdir(WEB) if f.endswith('.js'))
top_css = sorted(f for f in os.listdir(WEB) if f.endswith('.css'))
J = lambda names: [os.path.join(WEB, n) for n in names]
web = {
    'index.html': stat(J(['index.html'])),
    'eager_scripts': dict(stat(J(eager)), names=eager),
    'eager_css': dict(stat(J(css_eager)), names=css_eager),
    'all_top_js': stat(J(top_js)),
    'all_top_js_lines': sum(lines(p) for p in J(top_js)),
    'lazy_top_js': stat(J([n for n in top_js if n not in eager and n not in ('sw.js', 'gdrive_cb.js')])),
    'all_top_css': stat(J(top_css)),
    'theme_css': stat([os.path.join(WEB, 'themes', f) for f in sorted(os.listdir(os.path.join(WEB, 'themes')))]),
    'icons3d.js': stat(J(['icons/icons3d.js'])),
}
vend = []
for dp, dn, fn in os.walk(os.path.join(WEB, 'vendor')):
    vend += [os.path.join(dp, f) for f in fn if f.endswith('.js')]
web['vendor_js'] = stat(sorted(vend))
per = {}
for n in top_js + top_css:
    s = stat(J([n]))
    per[n] = {'raw': s['raw'], 'gzip': s['gzip'], 'lines': lines(os.path.join(WEB, n)), 'eager': n in eager or n in css_eager}
web['per_file'] = per
# whole web/ folder on disk, by top-level entry
tot = Counter()
cnt = Counter()
for dp, dn, fn in os.walk(WEB):
    rel = os.path.relpath(dp, WEB).replace(os.sep, '/')
    key = '(root)' if rel == '.' else rel.split('/')[0]
    for f in fn:
        tot[key] += os.path.getsize(os.path.join(dp, f))
        cnt[key] += 1
web['disk_by_folder'] = {k: {'bytes': tot[k], 'files': cnt[k]} for k in sorted(tot, key=lambda k: -tot[k])}
# service worker precache set (names inside the SHELL / MODULES arrays of sw.js)
sw = open(os.path.join(WEB, 'sw.js'), encoding='utf-8').read()
m1 = re.search(r'const SHELL = \[(.*?)\];', sw, re.S)
m2 = re.search(r'const MODULES = \[(.*?)\];', sw, re.S)
pre = []
for m in (m1, m2):
    body = re.sub(r'//[^\n]*', '', m.group(1))
    pre += re.findall(r"'([^']+)'", body)
pre_files = [p for p in pre if p != './']
exist = [p for p in pre_files if os.path.isfile(os.path.join(WEB, p))]
web['sw_precache'] = dict(stat(J(exist)), listed=len(pre_files), missing=[p for p in pre_files if p not in exist],
                          top_js_not_precached=[n for n in top_js if n not in pre_files and n != 'sw.js'])
# the module registry of app.js against the files
app = open(os.path.join(WEB, 'app.js'), encoding='utf-8').read()
reg = re.search(r'const MODULES = \{(.*?)\n\};', app, re.S).group(1)
names = re.findall(r'(?:^|[\s,{])([a-z][a-z0-9_]*): \{pages:', reg)
web['registry'] = {'modules': len(names), 'registered_without_file': [n for n in names if n + '.js' not in top_js],
                   'js_not_registered_not_eager': [n for n in top_js if n[:-3] not in names and n not in eager and n != 'sw.js']}
out['web'] = web

# ------------------------------------------------------------------ Kodi zips and the build
zips = {}
for aid in sorted(os.listdir(os.path.join(ROOT, 'repo'))):
    d = os.path.join(ROOT, 'repo', aid)
    if not os.path.isdir(d):
        continue
    for f in os.listdir(d):
        if f.endswith('.zip'):
            p = os.path.join(d, f)
            with zipfile.ZipFile(p) as z:
                infos = z.infolist()
                top = Counter()
                for i in infos:
                    parts = i.filename.split('/')
                    top['/'.join(parts[1:4]) if len(parts) > 4 else '/'.join(parts[1:-1]) or '(root)'] += i.compress_size
                ext = Counter()
                for i in infos:
                    ext[os.path.splitext(i.filename)[1].lower() or '(none)'] += i.compress_size
                zips[f] = {'bytes': os.path.getsize(p), 'files': len(infos), 'uncompressed': sum(i.file_size for i in infos),
                           'biggest_folders': top.most_common(8), 'by_ext': ext.most_common(8)}
out['addon_zips'] = zips
out['build_parts'] = {f: os.path.getsize(os.path.join(ROOT, 'build', f)) for f in sorted(os.listdir(os.path.join(ROOT, 'build')))
                      if os.path.isfile(os.path.join(ROOT, 'build', f))}
out['build_json'] = json.load(open(os.path.join(ROOT, 'build.json'), encoding='utf-8'))
out['build_json'].pop('parts', None)
out['build_json'].pop('url', None)

# ------------------------------------------------------------------ Python
py = {}
for name, base in (('plugin.video.nova', 'src/plugin.video.nova'), ('plugin.video.telescope', 'src/plugin.video.telescope'),
                   ('plugin.program.novawizard', 'src/plugin.program.novawizard'), ('src/tools', 'src/tools'),
                   ('src/qa', 'src/qa'), ('worker (js)', 'worker'), ('src/qa/web (js)', 'src/qa/web')):
    n = ln = by = 0
    exts = ('.js', '.mjs') if '(js)' in name else ('.py',)
    for dp, dn, fn in os.walk(os.path.join(ROOT, base)):
        dn[:] = [d for d in dn if d not in ('__pycache__', 'node_modules')]
        for f in fn:
            if f.endswith(exts):
                p = os.path.join(dp, f)
                n += 1
                ln += lines(p)
                by += os.path.getsize(p)
    py[name] = {'files': n, 'lines': ln, 'bytes': by}
out['code'] = py

if '--json' in sys.argv:
    with open(sys.argv[sys.argv.index('--json') + 1], 'w', encoding='utf-8') as f:
        json.dump(out, f, indent=1)
slim = json.loads(json.dumps(out))
slim['web'].pop('per_file')
print(json.dumps(slim, indent=1))
