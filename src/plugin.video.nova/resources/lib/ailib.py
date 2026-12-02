# -*- coding: utf-8 -*-
"""V7.0 (addendum L): the Kodi translation library (translation memory) - json shards in the add-on profile.

PUBLIC API (the Kodi twin of web TNLib)
    class Library(root)                      root = <profile>/ailib
        .lookup(lines, ctx) -> [{'i', 'text', 'exact', 'level'}]
              ctx = {'src', 'dst', 'spk', 'to', 'reg'} (gender of speaker / addressee 'm'|'f'|'', register)
              exact=True: same normalised text + same lang pair + same gender/register context -> use directly
              exact=False: a near match (token similarity >= NEAR) -> only a hint for the model
              A phrase whose gender/register context differs is never returned as exact.
        .put(entries)                         [{'src','dst','text','out','spk','to','reg','genre','title','level'}]
              a better (or equal) level replaces the stored one
        .stats() -> {'entries', 'shards', 'hits', 'near', 'miss'}
        .sync() -> 'local'                    Drive appDataFolder sync is NOT implemented on Kodi yet (later)
    norm(text) -> str
Never stores keys. Shard = <src>-<dst>/<2 hex of md5(norm)>.json; written atomically.
"""
import hashlib
import io
import json
import os
import re
import threading

NEAR = 0.72
MAX_NEAR_SCAN = 4000
_PUNCT = re.compile(r'[^\w\s\']+', re.U)
_SP = re.compile(r'\s+')
_TAG = re.compile(r'<[^>]+>|\{\\[^}]*\}')


def norm(text):
    t = _TAG.sub(' ', text or '').lower()
    t = _PUNCT.sub(' ', t)
    return _SP.sub(' ', t).strip()


def _ctx_key(c):
    c = c or {}
    return '%s|%s|%s' % (c.get('spk') or '', c.get('to') or '', c.get('reg') or '')


def _sim(a, b):
    ta, tb = set(a.split()), set(b.split())
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / float(len(ta | tb))


class Library(object):
    def __init__(self, root):
        self.root = root
        self._mem = {}          # shard path -> dict
        self._lock = threading.Lock()
        self.counts = {'hits': 0, 'near': 0, 'miss': 0}

    def _pair(self, src, dst):
        return '%s-%s' % (re.sub(r'\W', '', src or 'auto') or 'auto', re.sub(r'\W', '', dst or 'he') or 'he')

    def _shard(self, pair, n):
        return os.path.join(self.root, pair, hashlib.md5(n.encode('utf-8')).hexdigest()[:2] + '.json')

    def _load(self, path):
        d = self._mem.get(path)
        if d is None:
            d = {}
            try:
                with io.open(path, encoding='utf-8') as f:
                    d = json.load(f)
                if not isinstance(d, dict):
                    d = {}
            except (IOError, OSError, ValueError):
                d = {}
            self._mem[path] = d
        return d

    def _save(self, path, d):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tmp = path + '.tmp'
        with io.open(tmp, 'w', encoding='utf-8') as f:
            f.write(json.dumps(d, ensure_ascii=False))
        os.replace(tmp, path)

    def lookup(self, lines, ctx=None):
        ctx = ctx or {}
        pair = self._pair(ctx.get('src'), ctx.get('dst'))
        want = _ctx_key(ctx)
        out = []
        with self._lock:
            for i, line in enumerate(lines or []):
                n = norm(line)
                if not n:
                    continue
                rec = self._load(self._shard(pair, n)).get(n) or {}
                hit = rec.get(want)
                if hit:
                    self.counts['hits'] += 1
                    out.append({'i': i, 'text': hit['out'], 'exact': True, 'level': hit.get('level', 1)})
                    continue
                near = self._near(pair, n, want)
                if near:
                    self.counts['near'] += 1
                    out.append({'i': i, 'text': near[0], 'exact': False, 'level': near[1]})
                else:
                    self.counts['miss'] += 1
        return out

    def _near(self, pair, n, want):
        if len(n.split()) < 3:
            return None                      # short phrases: exact only (a near hit would be noise)
        d = os.path.join(self.root, pair)
        best, scanned = None, 0
        try:
            names = sorted(os.listdir(d))
        except OSError:
            return None
        for fn in names:
            if not fn.endswith('.json'):
                continue
            for k, rec in self._load(os.path.join(d, fn)).items():
                scanned += 1
                if scanned > MAX_NEAR_SCAN:
                    return best and best[1:]
                hit = rec.get(want)
                if not hit:
                    continue
                s = _sim(n, k)
                if s >= NEAR and (best is None or s > best[0]):
                    best = (s, hit['out'], hit.get('level', 1))
        return best and best[1:]

    def put(self, entries):
        dirty = {}
        with self._lock:
            for e in entries or []:
                n = norm(e.get('text'))
                o = (e.get('out') or '').strip()
                if not n or not o or norm(o) == n:
                    continue
                path = self._shard(self._pair(e.get('src'), e.get('dst')), n)
                d = self._load(path)
                rec = d.setdefault(n, {})
                ck = _ctx_key(e)
                lvl = int(e.get('level') or 1)
                old = rec.get(ck)
                if old and int(old.get('level') or 1) > lvl:
                    continue
                rec[ck] = {'out': o, 'level': lvl, 'genre': e.get('genre') or '', 'title': str(e.get('title') or '')}
                dirty[path] = d
            for path, d in dirty.items():
                try:
                    self._save(path, d)
                except (IOError, OSError):
                    pass
        return len(dirty)

    def stats(self):
        n, shards = 0, 0
        try:
            for pair in os.listdir(self.root):
                pd = os.path.join(self.root, pair)
                for fn in os.listdir(pd):
                    if fn.endswith('.json'):
                        shards += 1
                        n += sum(len(r) for r in self._load(os.path.join(pd, fn)).values())
        except OSError:
            pass
        res = dict(self.counts)
        res.update({'entries': n, 'shards': shards})
        return res

    def sync(self):
        return 'local'
