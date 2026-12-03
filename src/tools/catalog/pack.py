# -*- coding: utf-8 -*-
"""Writes the v1/ static files described in SCHEMA.md from the merged, ranked list."""
import io
import json
import os
import shutil
import struct

from merge import CODES
from util import tokens

REC = struct.Struct('<BBIHHHBBH')      # 16 bytes, see SCHEMA.md
PART = 32768
CAP = 3000
BUDGET_WARN = 300 * 1024 * 1024
BUDGET_FAIL = 400 * 1024 * 1024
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


def decade(y):
    return str(y // 10 * 10) if y else ''


def pack(titles, out, build, tmdb=None, sources=None, eps_state=None, dist=None, part_size=PART):
    PS = part_size
    if os.path.isdir(out):
        shutil.rmtree(out)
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
        _w(os.path.join(out, 'search', k + '.json'), {'t': toks, 'r': [post[x] for x in toks]})
    tvm_ids = set(t['tvmaze'] for t in titles if t['tvmaze'])
    counted = [eps[str(i)] for i in tvm_ids if str(i) in eps]
    counts['episodes'] = sum(counted)
    counts['episodesShows'] = len(counted)
    counts['episodesCoverage'] = round(len(counted) / float(len(tvm_ids)), 4) if tvm_ids else 0.0
    man = {'schema': 1, 'build': build, 'partSize': PS, 'parts': parts, 'total': n,
           'dict': {'genre': CODES, 'country': countries, 'lang': langs},
           'counts': dict({'open': counts}, **by), 'facetParts': fparts, 'tmdb': tmdb or {}, 'sources': sources or {},
           'search': {'keyLen': 3, 'cap': CAP}}
    _w(os.path.join(out, 'manifest.json'), man)
    _w(os.path.join(out, 'state', 'tvmaze_eps.json'), eps)
    if dist:
        for name in ('README.md', 'LICENSES.md'):
            src = os.path.join(dist, name)
            if os.path.exists(src):
                shutil.copy(src, os.path.join(out, name))
    size = sum(os.path.getsize(os.path.join(a, f)) for a, _, fs in os.walk(out) for f in fs)
    if size > BUDGET_FAIL:
        raise RuntimeError('catalogue too big: %d MB > 400 MB' % (size >> 20))
    return man, size


def read_core(path):
    with open(path, 'rb') as f:
        b = f.read()
    return [REC.unpack_from(b, i) for i in range(0, len(b), REC.size)]
