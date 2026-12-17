# -*- coding: utf-8 -*-
"""V9.4 open catalogue index (TeleNova/catalog/v1, schema 1 - src/tools/catalog/SCHEMA.md). Read-only client:
manifest, 16-byte core records, ids, names and the 3-char search files. Open data only (Wikidata CC0, TVmaze
CC BY-SA, anime-offline-database ODbL, Internet Archive) - no TMDB content is in the index. Python 3.8.
No Kodi imports at module level: the unit test runs it with a fixture folder (base = a file:// or a path)."""
import json
import os
import shutil
import struct
import unicodedata

DEFAULT_BASE = 'https://bennymat93.github.io/TeleNova/catalog/v1/'   # 9.4.3: inside the TeleNova site
REC = struct.Struct('<BBIHHHBBH')           # type, year-1870, genres, country+1, country2+1, lang+1, flags, imgKind, 0
REC_SIZE = 16
TYPES = {1: 'movie', 2: 'series', 3: 'anime', 4: 'pd'}
F_HE, F_RU, F_IMG, F_TMDB, F_IMDB, F_HEWIKI = 1, 2, 4, 8, 16, 32
PAGE = 50
# V9.4.1 (4יז): the parts of the catalogue the owner can switch off one by one (settings gcat_<part>, the same ids
# as the web twins). A record belongs to the source of its key; 'tmdb' is the TMDB export counts of System data.
PARTS = ('wikidata', 'tvmaze', 'animedb', 'archive', 'tmdb')
INDEX_PARTS = PARTS[:4]
MASTER = 'gcat_on'


def source_of(key):
    """the part a record comes from, by its key (SCHEMA.md ids/pNNN.json)"""
    k = key or ''
    if k.startswith('wQ'):
        return 'wikidata'
    if k.startswith('t'):
        return 'tvmaze'
    if k.startswith('n'):
        return 'animedb'
    if k.startswith('i'):
        return 'archive'
    return ''


def active_parts(get):
    """-> set of active parts from a setting reader get(id) -> str; empty when the master switch is off.
    An unset setting counts as on (the defaults are on)."""
    def on(k):
        return str(get(k) or 'true').lower() not in ('false', '0', 'off')
    if not on(MASTER):
        return set()
    return set(p for p in PARTS if on('gcat_' + p))
UA = {'User-Agent': 'TeleNova-Kodi/9.4'}
_FINALS = {u'ך': u'כ', u'ם': u'מ', u'ן': u'נ', u'ף': u'פ', u'ץ': u'צ', u'ё': u'е'}


# ------------------------------------------------------------------ normalisation (same as web / build)
def normalize(s):
    s = unicodedata.normalize('NFKD', s or u'')
    s = u''.join(ch for ch in s if not unicodedata.combining(ch)).lower()
    s = u''.join(_FINALS.get(ch, ch) for ch in s)
    return u''.join(ch if ch.isalnum() else u' ' for ch in s)


def tokens(s):
    return [t for t in normalize(s).split() if len(t) >= 2]


def search_key(tok):
    """file name (without .json) of the search bucket for a token: hex code points of the first 3 chars"""
    if len(tok) >= 3:
        return u''.join('%04x' % ord(c) for c in tok[:3])
    return u''.join('%04x' % ord(c) for c in tok[:2]) + u'_'


def decode(buf):
    """core part bytes -> list of dicts (r is the index inside the part; the caller adds the part offset)"""
    out = []
    for i in range(len(buf) // REC_SIZE):
        t, y, g, c, c2, l, fl, ik, _ = REC.unpack_from(buf, i * REC_SIZE)
        out.append({'type': t, 'year': (1870 + y) if y else 0, 'genres': g, 'country': c - 1, 'country2': c2 - 1,
                    'lang': l - 1, 'flags': fl, 'img': ik})
    return out


# ------------------------------------------------------------------ fetch + disk cache
class Index(object):
    def __init__(self, base=None, cache_dir=None, fetch=None, parts=None):
        self.parts = set(parts) if parts is not None else set(INDEX_PARTS)   # V9.4.1: active index parts
        self.base = (base or DEFAULT_BASE).rstrip('/') + '/'
        self.cache_dir = cache_dir
        self._fetch = fetch or _http
        self._man = None
        self._parts = {}

    def _get(self, rel, fresh=False):
        """bytes of base+rel; parts are kept on disk by their hash (manifest.files, 9.4.3) or else per build"""
        path = None
        url = self.base + rel
        if self.cache_dir and not fresh and self._man:
            h = (self._man.get('files') or {}).get(rel)
            if h:
                url += '?h=' + h
                path = os.path.join(self.cache_dir, 'h', rel.replace('/', os.sep) + '.' + _safe(h))
            else:
                path = os.path.join(self.cache_dir, _safe(self._man.get('build', 'x')), rel.replace('/', os.sep))
        if self._man and rel.startswith('search/') and self._man.get('order') and '?' not in url:
            url += '?o=' + _safe(self._man['order'])   # a search list belongs to one title order
        if path and os.path.exists(path):
            with open(path, 'rb') as f:
                return f.read()
        data = self._fetch(url)
        if path:
            try:
                d = os.path.dirname(path)
                if not os.path.isdir(d):
                    os.makedirs(d)
                with open(path, 'wb') as f:
                    f.write(data)
            except Exception:
                pass
        return data

    def manifest(self):
        if self._man is None:
            man = json.loads(self._get('manifest.json', fresh=True).decode('utf-8'))
            if man.get('schema') != 1:
                raise ValueError('catalogue schema %r' % man.get('schema'))
            self._man = man
            self._prune()
        return self._man

    def _prune(self):
        if not self.cache_dir or not os.path.isdir(self.cache_dir):
            return
        keep = _safe(self._man.get('build', 'x'))
        for n in os.listdir(self.cache_dir):
            if n != keep and n != 'h':
                shutil.rmtree(os.path.join(self.cache_dir, n), True)
        files = self._man.get('files') or {}
        hd = os.path.join(self.cache_dir, 'h')
        if files and os.path.isdir(hd):   # 9.4.3: drop part files whose hash is no longer in the manifest
            want = set(rel.replace('/', os.sep) + '.' + _safe(h) for rel, h in files.items())
            for root, _, fs in os.walk(hd):
                for f in fs:
                    full = os.path.join(root, f)
                    if os.path.relpath(full, hd) not in want:
                        try:
                            os.remove(full)
                        except OSError:
                            pass

    def part(self, p, lang='en'):
        key = (p, lang)
        if key not in self._parts:
            self.manifest()
            nm = 'p%03d' % p
            core = decode(self._get('core/%s.bin' % nm))
            ids = json.loads(self._get('ids/%s.json' % nm).decode('utf-8'))
            names = {}
            for l in _langs(lang):
                try:
                    names[l] = json.loads(self._get('names/%s/%s.json' % (l, nm)).decode('utf-8'))
                except Exception:
                    names[l] = []
            ps = self._man['partSize']
            rows = []
            for i, rec in enumerate(core):
                rec['r'] = p * ps + i
                rec['ids'] = ids[i] if i < len(ids) else ['', 0, '', 0, 0, '', '', '']
                rec['key'] = rec['ids'][0]
                rec['names'] = dict((l, (names[l][i] if i < len(names[l]) else '')) for l in names)
                rec['name'] = _pick(rec['names'], lang)
                rows.append(rec)
            self._parts[key] = rows
        return self._parts[key]

    # -------------------------------------------------------------- filter / paging
    def _parts_for(self, flt):
        man = self.manifest()
        allowed = set(range(man['parts']))
        fp = man.get('facetParts') or {}
        for fk, mk in (('genre', 'g'), ('country', 'c'), ('lang', 'l'), ('decade', 'd')):
            v = flt.get(fk)
            if v not in (None, '') and mk in fp:
                allowed &= set(fp[mk].get(str(v), []))
        return sorted(allowed)

    def match(self, rec, flt):
        man = self.manifest()
        d = man['dict']
        if not self.all_on() and source_of(rec.get('key')) not in self.parts:
            return False
        if flt.get('type') and TYPES.get(rec['type']) != flt['type']:
            return False
        if flt.get('genre'):
            try:
                gi = d['genre'].index(flt['genre'])
            except ValueError:
                return False
            if not rec['genres'] & (1 << gi):
                return False
        if flt.get('country'):
            cs = [d['country'][i] for i in (rec['country'], rec['country2']) if 0 <= i < len(d['country'])]
            if flt['country'] not in cs:
                return False
        if flt.get('lang') and not (0 <= rec['lang'] < len(d['lang']) and d['lang'][rec['lang']] == flt['lang']):
            return False
        if flt.get('decade') not in (None, ''):
            if not rec['year'] or rec['year'] // 10 * 10 != int(flt['decade']):
                return False
        if flt.get('year') not in (None, '') and rec['year'] != int(flt['year']):
            return False
        if flt.get('hasHe') and not rec['flags'] & F_HE:
            return False
        return True

    def all_on(self):
        return all(p in self.parts for p in INDEX_PARTS)

    def page(self, flt, start=0, n=PAGE, lang='en'):
        """(rows, next_start) - rows of rank >= start that match, at most n; next_start None at the end"""
        ps = self.manifest()['partSize']
        out = []
        for p in self._parts_for(flt):
            if (p + 1) * ps <= start:
                continue
            for rec in self.part(p, lang):
                if rec['r'] < start or not self.match(rec, flt):
                    continue
                if len(out) == n:
                    return out, rec['r']
                out.append(rec)
        return out, None

    def count(self, flt):
        """exact count: manifest numbers for one facet, otherwise a scan"""
        man = self.manifest()
        c = man.get('counts') or {}
        keys = [k for k in ('type', 'genre', 'country', 'lang', 'decade', 'year', 'hasHe') if flt.get(k) not in (None, '')]
        if not self.all_on():                   # V9.4.1: manifest numbers cover every part - scan instead
            keys = keys + ['_parts', '_scan']
        if not keys:
            return man.get('total', 0)
        if len(keys) == 1:
            k = keys[0]
            v = flt[k]
            if k == 'type':
                return (c.get('open') or {}).get({'movie': 'm', 'series': 's', 'anime': 'a', 'pd': 'p'}.get(v, '?'), 0)
            if k == 'hasHe':
                return (c.get('open') or {}).get('withHe', 0)
            tbl = {'genre': 'byGenre', 'country': 'byCountry', 'lang': 'byLang', 'decade': 'byDecade', 'year': 'byYear'}[k]
            if str(v) in (c.get(tbl) or {}):
                return c[tbl][str(v)]
        n = 0
        for p in self._parts_for(flt):
            n += sum(1 for rec in self.part(p) if self.match(rec, flt))
        return n

    # -------------------------------------------------------------- search
    def search(self, q, lang='en', limit=PAGE):
        toks = tokens(q)
        if not toks:
            return []
        cap = (self.manifest().get('search') or {}).get('cap', 3000)
        sets = []
        for t in toks:
            try:
                b = json.loads(self._get(search_path(search_key(t), self.manifest())).decode('utf-8'))
            except Exception:
                return []
            ranks = set()
            for tok, rl in zip(b.get('t', []), b.get('r', [])):
                if tok.startswith(t):
                    ranks.update(rl)
            sets.append(ranks)
        hit = set.intersection(*sets) if sets else set()
        ps = self.manifest()['partSize']
        res = []
        for r in sorted(hit)[:cap]:
            rec = self.part(r // ps, lang)[r % ps]
            if not self.all_on() and source_of(rec['key']) not in self.parts:
                continue
            words = set()
            for nm in rec['names'].values():
                words.update(tokens(nm))
            if all(any(w.startswith(t) for w in words) for t in toks):
                exact = any(normalize(nm).strip().startswith(normalize(q).strip()) for nm in rec['names'].values() if nm)
                res.append((0 if exact else 1, r, rec))
        res.sort(key=lambda x: (x[0], x[1]))
        return [x[2] for x in res[:limit]]


def image(rec):
    """poster URL from the ids already in the index (no API call); '' when none"""
    ids = rec.get('ids') or []
    k = rec.get('img')
    try:
        if k == 1 and ids[2]:
            return 'https://images.metahub.space/poster/medium/%s/img' % ids[2]
        if k in (2, 3) and ids[7]:
            p = ids[7]
            if p.startswith('http'):
                return p
            return ('https://static.tvmaze.com' if k == 2 else 'https://cdn.myanimelist.net') + (p if p.startswith('/') else '/' + p)
        if k == 4 and ids[5]:
            return 'https://archive.org/services/img/%s' % ids[5]
    except (IndexError, TypeError):
        pass
    return ''


def _langs(lang):
    out = []
    for l in (lang, 'en', 'o'):
        if l in ('he', 'en', 'ru', 'o') and l not in out:
            out.append(l)
    return out


def _pick(names, lang):
    for l in _langs(lang):
        if names.get(l):
            return names[l]
    return ''


def search_path(k, man):
    """search/<key>.json, or nested search/<c1>/<c2>/<c3 or _>.json (manifest search.nest)"""
    s = (man or {}).get('search') or {}
    return ('search/%s/%s/%s.json' % (k[:4], k[4:8], k[8:] or '_')) if s.get('nest') else 'search/%s.json' % k


def _safe(s):
    return ''.join(c if c.isalnum() else '_' for c in str(s))[:40]


def _http(u):
    if u.startswith('file://') or os.path.isabs(u):
        path = (u[7:] if u.startswith('file://') else u).split('?')[0]
        with open(path, 'rb') as f:
            return f.read()
    from urllib.request import Request, urlopen
    h = dict(UA)
    h['Accept-Encoding'] = 'gzip'   # 9.4.3: Pages gzips json / bin; 3-4x less to download
    with urlopen(Request(u, headers=h), timeout=15) as r:
        data = r.read()
        if (r.headers.get('Content-Encoding') or '').lower() == 'gzip':
            import gzip
            data = gzip.decompress(data)
        return data


# ------------------------------------------------------------------ details fallback (keyless; 1.5)
def details(rec, lang='en', fetch=None):
    """{'plot', 'credit'} from Wikipedia (hewiki title / he only) then TVmaze; '' when nothing"""
    fetch = fetch or _http
    ids = rec.get('ids') or []
    from urllib.parse import quote
    hew = ids[6] if len(ids) > 6 else ''
    if hew and lang == 'he':
        try:
            j = json.loads(fetch('https://he.wikipedia.org/api/rest_v1/page/summary/' + quote(hew.replace(' ', '_'))).decode('utf-8'))
            if j.get('extract'):
                return {'plot': j['extract'], 'credit': u'מתוך ויקיפדיה · CC BY-SA 4.0'}
        except Exception:
            pass
    # 11.11.0: the web twin's order (metaindex.js synopsis): the Wikipedia of the viewer's language through the
    # Wikidata item, TVmaze, the Internet Archive, English Wikipedia, Cinemeta by IMDb id. Kodi asked Hebrew Wikipedia
    # and TVmaze only: a Wikidata film (most of the index) had no plot at all in English / Russian, or in Hebrew
    # without a Hebrew article
    wd = ids[0] if ids and str(ids[0]).startswith('wQ') else ''

    def wiki(l):
        if not wd:
            return None
        j = json.loads(fetch('https://www.wikidata.org/w/api.php?action=wbgetentities&ids=%s&props=sitelinks&sitefilter=%swiki&format=json'
                             % (quote(wd[1:]), l)).decode('utf-8'))
        sl = (((j.get('entities') or {}).get(wd[1:]) or {}).get('sitelinks') or {}).get(l + 'wiki') or {}
        if not sl.get('title'):
            return None
        s = json.loads(fetch('https://%s.wikipedia.org/api/rest_v1/page/summary/%s' % (l, quote(sl['title'].replace(' ', '_')))).decode('utf-8'))
        return {'plot': s['extract'], 'credit': (u'מתוך ויקיפדיה' if l == 'he' else 'Wikipedia') + u' · CC BY-SA 4.0'} if s.get('extract') else None

    def tvmaze():
        tvm = ids[3] if len(ids) > 3 else 0
        if not tvm:
            return None
        import re
        j = json.loads(fetch('https://api.tvmaze.com/shows/%d' % int(tvm)).decode('utf-8'))
        txt = re.sub(r'<[^>]+>', '', j.get('summary') or '').strip()
        return {'plot': txt, 'credit': 'TVmaze · CC BY-SA 4.0'} if txt else None

    def archive():
        ia = ids[5] if len(ids) > 5 else ''
        if not ia:
            return None
        import re
        j = json.loads(fetch('https://archive.org/metadata/%s/metadata' % quote(str(ia))).decode('utf-8'))
        d = (j.get('result') or {}).get('description') or ''
        d = d[0] if isinstance(d, list) and d else d
        txt = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', str(d or ''))).strip()
        return {'plot': txt, 'credit': 'Internet Archive'} if txt else None

    def cinemeta():
        tt = ids[2] if len(ids) > 2 else ''
        if not str(tt or '').startswith('tt'):
            return None
        kind = 'series' if rec.get('type') in (2, 3) else 'movie'
        j = json.loads(fetch('https://v3-cinemeta.strem.io/meta/%s/%s.json' % (kind, tt)).decode('utf-8'))
        txt = ((j.get('meta') or {}).get('description') or '').strip()
        return {'plot': txt, 'credit': 'Cinemeta'} if txt else None

    tries = [lambda: wiki(lang) if lang in ('he', 'en', 'ru') and not (hew and lang == 'he') else None, tvmaze, archive]
    if lang != 'en':
        tries.append(lambda: wiki('en'))
    tries.append(cinemeta)
    for f in tries:
        try:
            r = f()
            if r:
                return r
        except Exception:
            pass
    return {'plot': '', 'credit': ''}


# ------------------------------------------------------------------ Kodi glue
def kodi_index():
    import xbmcaddon
    import xbmcvfs
    a = xbmcaddon.Addon('plugin.video.nova')
    base = (a.getSetting('cat_base') or '').strip() or DEFAULT_BASE
    cache = xbmcvfs.translatePath('special://profile/addon_data/plugin.video.nova/catindex')
    return Index(base, cache, parts=kodi_parts() & set(INDEX_PARTS))


def kodi_parts():
    """V9.4.1: the active parts on this Kodi (empty = the master switch 'Global catalogue' is off)"""
    import xbmcaddon
    return active_parts(xbmcaddon.Addon('plugin.video.nova').getSetting)
