# -*- coding: utf-8 -*-
"""Writes the v1/ static files described in SCHEMA.md from the merged, ranked list."""
import hashlib
import io
import json
import os
import shutil
import struct
import tempfile

from merge import CODES
from util import tokens

REC = struct.Struct('<BBIHHHBBH')      # 16 bytes, see SCHEMA.md
PART = 16384                           # 9.4.3: half the first page on a phone (the client reads it from the manifest)
CAP = 3000
BUDGET_WARN = 200 * 1024 * 1024
BUDGET_FAIL = 300 * 1024 * 1024        # 9.4.3: the catalogue shares the 1 GB Pages site with the app
FLAG = {'he': 1, 'ru': 2, 'img': 4, 'tmdb': 8, 'imdb': 16, 'hewiki': 32, 'eps': 64}


def _w(path, obj):
    d = os.path.dirname(path)
    if d and not os.path.isdir(d):
        os.makedirs(d)
    with io.open(path, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(obj, f, ensure_ascii=False, separators=(',', ':'), sort_keys=True)


def skey(tok):
    """search file key: hex code points of the first 3 chars (or 2 chars + '_')."""
    h = ''.join('%04x' % ord(c) for c in tok[:3])
    return h if len(tok) >= 3 else h + '_'


def spath(key, nest):
    """search file path (relative): flat search/<key>.json or nested search/<c1>/<c2>/<c3 or _>.json"""
    if not nest:
        return 'search/' + key + '.json'
    return 'search/%s/%s/%s.json' % (key[:4], key[4:8], key[8:] or '_')


def fhash(path):
    with open(path, 'rb') as f:
        return hashlib.sha1(f.read()).hexdigest()[:10]


def prev_order(out):
    """keys in the order of the build already in out/ (ids parts), [] when there is none"""
    man = None
    try:
        with io.open(os.path.join(out, 'manifest.json'), encoding='utf-8') as f:
            man = json.load(f)
    except Exception:
        return [], None
    keys = []
    for p in range(man.get('parts', 0)):
        try:
            with io.open(os.path.join(out, 'ids', 'p%03d.json' % p), encoding='utf-8') as f:
                keys += [r[0] for r in json.load(f)]
        except Exception:
            return [], None
    return keys, man


def freeze(titles, keys):
    """9.4.3 frozen order: titles already published keep their row. A vanished title's row goes to the best new title
    (or, when there are none, to the last row, so nothing else shifts); the other new titles go at the end in rank
    order. -> (titles, appendFrom = first appended row)"""
    by = dict((t['key'], t) for t in titles)
    known = set(keys)
    new = [t for t in titles if t['key'] not in known]
    slots = [by.get(k) for k in keys]
    holes = [i for i, t in enumerate(slots) if t is None]
    for i in holes:
        if new:
            slots[i] = new.pop(0)
    for i in holes:
        if slots[i] is None:
            while slots and slots[-1] is None:
                slots.pop()
            if i < len(slots):
                slots[i] = slots.pop()
    while slots and slots[-1] is None:
        slots.pop()
    start = len(slots)
    return slots + new, start


def sync(src, dst):
    """copy into dst only the files whose bytes changed, delete files gone from src -> (changed, removed, bytes)"""
    changed, removed, nbytes = [], [], 0
    for root, _, fs in os.walk(src):
        for f in fs:
            s = os.path.join(root, f)
            rel = os.path.relpath(s, src)
            d = os.path.join(dst, rel)
            with open(s, 'rb') as fh:
                b = fh.read()
            old = None
            if os.path.exists(d):
                with open(d, 'rb') as fh:
                    old = fh.read()
            if old != b:
                if not os.path.isdir(os.path.dirname(d)):
                    os.makedirs(os.path.dirname(d))
                with open(d, 'wb') as fh:
                    fh.write(b)
                changed.append(rel.replace(os.sep, '/'))
                nbytes += len(b)
    for root, _, fs in os.walk(dst):
        for f in fs:
            d = os.path.join(dst, os.path.relpath(os.path.join(root, f), dst))
            if not os.path.exists(os.path.join(src, os.path.relpath(d, dst))):
                os.remove(d)
                removed.append(os.path.relpath(d, dst).replace(os.sep, '/'))
    for root, ds, fs in sorted(os.walk(dst), key=lambda x: -len(x[0])):
        if root != dst and not os.listdir(root):
            os.rmdir(root)
    return changed, removed, nbytes


def decade(y):
    return str(y // 10 * 10) if y else ''


def pack(titles, out, build, tmdb=None, sources=None, eps_state=None, dist=None, part_size=PART, site=False, order=None,
         append_from=None, keep=()):
    """site=False: the plain schema-1 tree written fresh (fixtures, tests).
    site=True (9.4.3, catalog/v1 in the TeleNova repo): nested search files, per-file hashes in manifest.files, the
    order fields, and only the files whose bytes changed are rewritten (git then stores small deltas).
    keep: relative paths in out/ that the build does not write but must survive (e.g. state/ on a daily run)."""
    PS = part_size
    final = out
    if site:
        out = tempfile.mkdtemp(prefix='catpack_')
    elif os.path.isdir(out):
        shutil.rmtree(out)
    if not os.path.isdir(out):
        os.makedirs(out)
    countries = sorted(set(c for t in titles for c in t['countries']))
    langs = sorted(set(t['lang'] for t in titles if t['lang']))
    ci = {c: i for i, c in enumerate(countries)}
    li = {l: i for i, l in enumerate(langs)}
    gi = {g: i for i, g in enumerate(CODES)}
    n = len(titles)
    parts = (n + PS - 1) // PS
    counts = {'m': 0, 's': 0, 'a': 0, 'p': 0, 'withHe': 0, 'withRu': 0, 'withImg': 0, 'withTmdb': 0}
    by = {'byGenre': {}, 'byCountry': {}, 'byLang': {}, 'byDecade': {}, 'byYear': {}}
    fparts = {'g': {}, 'c': {}, 'l': {}, 'd': {}}
    post = {}

    def bump(group, k, p, fk):
        by[group][k] = by[group].get(k, 0) + 1
        if fk:
            s = fparts[fk].setdefault(k, [])
            if not s or s[-1] != p:
                s.append(p)

    eps = eps_state or {}
    counts['withEps'] = 0
    for p in range(parts):
        chunk = titles[p * PS:(p + 1) * PS]
        buf = bytearray()
        ids, names = [], {'he': [], 'en': [], 'ru': [], 'o': []}
        for j, t in enumerate(chunk):
            r = p * PS + j
            gm = 0
            for g in t['genres']:
                if g in gi:
                    gm |= 1 << gi[g]
            c = t['countries']
            fl = ((FLAG['he'] if t['he'] else 0) | (FLAG['ru'] if t['ru'] else 0) | (FLAG['img'] if t['imgKind'] else 0) |
                  (FLAG['tmdb'] if t['tmdb'] else 0) | (FLAG['imdb'] if t['imdb'] else 0) | (FLAG['hewiki'] if t['hewiki'] else 0))
            # 9.4.1: the series whose episodes are counted (so the Episodes window lists exactly those)
            if t['tvmaze'] and str(t['tvmaze']) in eps:
                fl |= FLAG['eps']
                counts['withEps'] += 1
            buf += REC.pack(t['type'], t['year'] - 1870 if t['year'] else 0, gm, ci[c[0]] + 1 if c else 0,
                            ci[c[1]] + 1 if len(c) > 1 else 0, li[t['lang']] + 1 if t['lang'] else 0, fl, t['imgKind'], 0)
            ids.append([t['key'], t['tmdb'], t['imdb'], t['tvmaze'], t['anilist'], t['ia'], t['hewiki'],
                        t['imgPath'] if t['imgKind'] in (2, 3) else ''])
            for k in names:
                names[k].append(t[k])
            counts['msap'[t['type'] - 1]] += 1
            counts['withHe'] += bool(t['he'])
            counts['withRu'] += bool(t['ru'])
            counts['withImg'] += bool(t['imgKind'])
            counts['withTmdb'] += bool(t['tmdb'])
            for g in sorted(t['genres']):
                if g in gi:
                    bump('byGenre', g, p, 'g')
            for cc in c:
                bump('byCountry', cc, p, 'c')
            if t['lang']:
                bump('byLang', t['lang'], p, 'l')
            if t['year']:
                bump('byDecade', decade(t['year']), p, 'd')
                bump('byYear', str(t['year']), p, None)
            seen = set()
            for k in ('he', 'en', 'ru', 'o'):
                for tok in tokens(t[k]):
                    if tok in seen:
                        continue
                    seen.add(tok)
                    lst = post.setdefault(tok, [])
                    if len(lst) < CAP:
                        lst.append(r)
        cpath = os.path.join(out, 'core', 'p%03d.bin' % p)
        if not os.path.isdir(os.path.dirname(cpath)):
            os.makedirs(os.path.dirname(cpath))
        with open(cpath, 'wb') as f:
            f.write(bytes(buf))
        _w(os.path.join(out, 'ids', 'p%03d.json' % p), ids)
        for k, arr in names.items():
            _w(os.path.join(out, 'names', k, 'p%03d.json' % p), arr)
    files = {}
    for tok in sorted(post):
        files.setdefault(skey(tok), []).append(tok)
    for k, toks in files.items():
        _w(os.path.join(out, *spath(k, site).split('/')), {'t': toks, 'r': [post[x] for x in toks]})
    tvm_ids = set(t['tvmaze'] for t in titles if t['tvmaze'])
    counted = [eps[str(i)] for i in tvm_ids if str(i) in eps]
    counts['episodes'] = sum(counted)
    counts['episodesShows'] = len(counted)
    counts['episodesCoverage'] = round(len(counted) / float(len(tvm_ids)), 4) if tvm_ids else 0.0
    man = {'schema': 1, 'build': build, 'partSize': PS, 'parts': parts, 'total': n,
           'dict': {'genre': CODES, 'country': countries, 'lang': langs},
           'counts': dict({'open': counts}, **by), 'facetParts': fparts, 'tmdb': tmdb or {}, 'sources': sources or {},
           'search': {'keyLen': 3, 'cap': CAP}}
    if site:
        man['search']['nest'] = 1
        man['order'] = order or build[:10]
        man['appendFrom'] = n if append_from is None else append_from
        man['files'] = dict((rel, fhash(os.path.join(out, *rel.split('/'))))
                            for rel in sorted(['core/p%03d.bin' % p for p in range(parts)] + ['ids/p%03d.json' % p for p in range(parts)] +
                                              ['names/%s/p%03d.json' % (k, p) for k in ('he', 'en', 'ru', 'o') for p in range(parts)]))
    _w(os.path.join(out, 'manifest.json'), man)
    if eps_state is not None or not site:
        _w(os.path.join(out, 'state', 'tvmaze_eps.json'), eps)
    if dist:
        for name in ('README.md', 'LICENSES.md'):
            src = os.path.join(dist, name)
            if os.path.exists(src):
                shutil.copy(src, os.path.join(out, name))
    for rel in keep:
        s = os.path.join(final, *rel.split('/'))
        if os.path.exists(s) and not os.path.exists(os.path.join(out, *rel.split('/'))):
            if not os.path.isdir(os.path.dirname(os.path.join(out, *rel.split('/')))):
                os.makedirs(os.path.dirname(os.path.join(out, *rel.split('/'))))
            shutil.copy(s, os.path.join(out, *rel.split('/')))
    size = sum(os.path.getsize(os.path.join(a, f)) for a, _, fs in os.walk(out) for f in fs)
    if size > BUDGET_FAIL:
        if site:
            shutil.rmtree(out, True)
        raise RuntimeError('catalogue too big: %d MB > %d MB' % (size >> 20, BUDGET_FAIL >> 20))
    if site:
        if not os.path.isdir(final):
            os.makedirs(final)
        changed, removed, nbytes = sync(out, final)
        shutil.rmtree(out, True)
        rep = {'build': build, 'order': man['order'], 'titles': n, 'parts': parts, 'bytes': size,
               'files': sum(len(fs) for _, _, fs in os.walk(final)), 'changed': len(changed), 'removed': len(removed),
               'changedBytes': nbytes}
        man['_report'] = rep
    return man, size


def read_core(path):
    with open(path, 'rb') as f:
        b = f.read()
    return [REC.unpack_from(b, i) for i in range(0, len(b), REC.size)]
