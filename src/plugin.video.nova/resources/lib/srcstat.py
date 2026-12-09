# -*- coding: utf-8 -*-
"""The one counting model behind every number about a source. Twin of web/srcstat.js: the states, the stat format and
the rules are described at the head of that file. Words and the fixed titles come from ../srcstat.json, written by
`node src/qa/web/t_srcstat.js --write`; shared vectors: src/qa/web/mysources/srcstat_vectors.json. Python 3.8, no Kodi.

API: cell, total, valid, tally, estimate, pick, is_debrid, grade, verdict, coverage, cells_of, score, view, overall,
only, title_key, text, num, is_old
"""
import io
import json
import math
import os
import re

KINDS = ('movie', 'series', 'live', 'radio', 'other')
with io.open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'srcstat.json'), encoding='utf-8') as _f:
    _D = json.load(_f)
SET, SET_V, SET_WEAK, TXT = _D['set'], _D['v'], _D['weak'], _D['txt']
KCHAR = {'m': 'movie', 's': 'series', 'l': 'live', 'r': 'radio'}


def _s(v):
    return '' if v is None else str(v)


def _clamp(x):
    return 1.0 if x > 1 else x if x > 0 else 0.0


def rnd(x):
    """Math.round of JS (half up)"""
    return int(math.floor(x + 0.5))


def kind_at(i, ks=''):
    if ks:
        return KCHAR.get(ks[i:i + 1], 'other')
    return 'series' if i < len(SET) and ':' in SET[i][0] else 'movie'


# ---------------------------------------------------------------- counting
def cell(found, works=0, broken=0, ready=0):
    works, broken, ready = max(0, works or 0), max(0, broken or 0), max(0, ready or 0)
    tested = works + broken
    found = max(found or 0, tested + ready)
    return {'found': found, 'works': works, 'broken': broken, 'ready': ready, 'open': found - tested - ready,
            'tested': tested, 'untested': found - tested}


def valid(c):
    return c['tested'] == c['works'] + c['broken'] and c['untested'] == c['ready'] + c['open'] and \
        c['found'] == c['tested'] + c['untested'] and c['open'] >= 0


def total(cells):
    cells = list(cells)
    return cell(*[sum(c[k] for c in cells) for k in ('found', 'works', 'broken', 'ready')])


def tally(found, rows):
    n, per = {}, {}
    for r in rows or []:
        k = r.get('kind') if r.get('kind') in KINDS else 'other'
        x = n.setdefault(k, {'seen': 0, 'works': 0, 'broken': 0, 'ready': 0, 'open': 0})
        x['seen'] += 1
        x[r['state']] += 1
    for k in KINDS:
        x = n.get(k) or {}
        f = max((found or {}).get(k) or 0, x.get('seen') or 0)
        if f:
            per[k] = cell(f, x.get('works'), x.get('broken'), x.get('ready'))
    return per


def estimate(c):
    """Wilson 95% range of the working share, applied only to the part that was not tested"""
    if not c or not c['tested']:
        return None
    skip, n = min(c.get('skip') or 0, c['found'] - c['tested']), c['tested']
    rest = c['found'] - n - skip
    if skip * 2 > c['found']:                           # most of them cannot be tested here
        return None
    if not rest:
        return {'lo': c['works'], 'hi': c['works'], 'mid': c['works'], 'exact': True}
    if n < 8:
        return None
    p, z2 = c['works'] / float(n), 3.8416
    d = 1 + z2 / n
    m, h = (p + z2 / (2 * n)) / d, 1.96 * math.sqrt(p * (1 - p) / n + z2 / (4 * n * n)) / d
    return {'lo': c['works'] + rnd(rest * _clamp(m - h)), 'hi': c['works'] + rnd(rest * _clamp(m + h)),
            'mid': c['works'] + rnd(rest * p), 'exact': False}


def _rng(seed):
    a, full = [seed & 0xffffffff], 0xffffffff

    def r():
        a[0] = (a[0] + 0x6D2B79F5) & full
        t = ((a[0] ^ (a[0] >> 15)) * (a[0] | 1)) & full
        t = ((t + (((t ^ (t >> 7)) * (t | 61)) & full)) & full) ^ t
        return ((t ^ (t >> 14)) & full) / 4294967296.0
    return r


def pick(items, n, seed=1):
    """stratified random sample: every kind gets a floor, the rest by size; inside a kind spread over the categories"""
    items = list(items or [])
    if len(items) <= n:
        return items
    r, kinds, order = _rng(seed or 1), {}, []
    for x in items:
        k = _s(x.get('kind'))
        if k not in kinds:
            kinds[k] = []
            order.append(k)
        kinds[k].append(x)
    floor = max(1, n // len(order) // 2)
    want = dict((k, min(floor, len(kinds[k]))) for k in order)
    spare = left = n - sum(want.values())
    room = sum(len(kinds[k]) - want[k] for k in order)
    for k in order:
        gap = len(kinds[k]) - want[k]
        add = min(gap, spare * gap // room)
        want[k] += add
        left -= add
    for k in order:
        add = min(left, len(kinds[k]) - want[k])
        want[k] += add
        left -= add
    out = []
    for k in order:
        rows = sorted(((_s(x.get('group')), r(), i) for i, x in enumerate(kinds[k])), key=lambda t: t[:2])
        step = len(rows) / float(want[k])
        at = r() * step
        out += [kinds[k][rows[min(len(rows) - 1, int(at + i * step))][2]] for i in range(want[k])]
    return out


# ---------------------------------------------------------------- one link
DEBRID = re.compile(r'real-?debrid|all-?debrid|premiumize|debrid-?link|torbox|offcloud|easydebrid|put\.?io|debrid', re.I)
DEBRID_URL = re.compile(r'/resolve/|/playback/|streaming_provider|[?&/|](?:realdebrid|alldebrid|premiumize|debridlink|torbox|'
                        r'offcloud|easydebrid|putio)(?:=|/)|[/=|][a-f0-9]{40}(?:[/?&|.]|$)', re.I)
READY = re.compile(r'\[(?:RD|AD|PM|TB|DL|OC|ED)\+\]|⚡|\b(?:instant|cached)\b', re.I)
UNREADY = re.compile(r'\[(?:RD|AD|PM|TB|DL|OC|ED) ?download\]|⏳|⬇|\b(?:uncached|not cached)\b', re.I)
TAG = re.compile(r'(?:^|[\s\[|(])(?:RD|AD|PM|TB|DL|OC|ED)(?:[+\s\]|)⚡⏳⬇]|$)')


def is_debrid(words, rows=()):
    """does this add-on play through a debrid service? (then none of its links is fetched: it could start a download)"""
    def one(r):
        label = _s(r.get('label'))
        return any(x.search(label) for x in (READY, UNREADY, TAG, DEBRID)) or DEBRID_URL.search(_s(r.get('url')))
    return bool(DEBRID.search(_s(words)) or any(one(r) for r in rows))


def grade(row, links=False, debrid=False):
    """a row settled by its label -> (state, why); None = it may be probed"""
    u, name = _s(row.get('url')), _s(row.get('name'))
    label = _s(row.get('label') or row.get('name'))
    if links and re.search(r'\b(sample|trailer)\b', name, re.I) and not re.search(r'\b(1080p|720p|2160p)\b', name, re.I):
        return 'open', 'sample'
    if UNREADY.search(label):
        return 'open', 'uncached'
    if links and READY.search(label):
        return 'ready', 'cached'
    if re.match('magnet:', u, re.I):
        return 'open', 'torrent'
    if debrid or DEBRID_URL.search(u):
        return 'open', 'debrid'
    if not re.match(r'https?:|plugin://plugin\.video\.telescope/\?mode=drive&', u, re.I):
        return 'open', 'scheme'
    return None


def verdict(r):
    if not r:
        return 'open'
    if r.get('timeout'):
        return 'retry'
    if r.get('opaque'):
        return 'open'
    if r.get('error'):
        return 'broken' if r.get('dns') else 'retry'
    if r.get('placeholder'):
        return 'broken'
    s = int(r.get('status') or 0)
    if s in (200, 206):
        return 'works'
    if s in (429, 408) or 500 <= s < 600:
        return 'retry'
    return 'broken' if 400 <= s < 500 else 'open'


# ---------------------------------------------------------------- what a stream add-on covers
def coverage(mp, ks=''):
    def zero():
        return dict((k, 0) for k in ('of', 'asked', 'answered', 'any', 'ready', 'works', 'broken', 'open'))
    out = dict(zero(), per={}, groups={})
    for i, c in enumerate(_s(mp)):
        cells = [out, out['per'].setdefault(kind_at(i, ks), zero())]
        if not ks and i < len(SET):
            cells.append(out['groups'].setdefault(SET[i][3], zero()))
        for x in cells:
            x['of'] += 1
            x['asked'] += int(c != '-')
            x['answered'] += int(c not in '-x')
            if c not in '-x0':
                x['any'] += 1
                x[{'2': 'ready', '3': 'works', 'b': 'broken'}.get(c, 'open')] += 1
    return out


# ---------------------------------------------------------------- score: known parts only
def cells_of(st):
    per = (st or {}).get('per') or {}
    out = dict((k, cell(*per[k][:4])) for k in KINDS if per.get(k))
    for k in out:
        if len(per[k]) > 4 and per[k][4]:
            out[k]['skip'] = per[k][4]
    return out


def speed_part(ms):
    return None if ms is None else _clamp(1 - (ms - 500) / 7500.0)


def _share(n, of):
    return _clamp(n / float(of)) if of else None


def score(st):
    top, tested, n, exact, main, parts = [100, ''], 0, 0, False, None, []

    def hold(most, why):
        if most < top[0]:
            top[:] = [most, why]
    dup = 1 - st['dup'][0] / float(st['dup'][1]) if st.get('dup') and st['dup'][1] else None
    q = st.get('q') or {}
    hd = _share(q.get('hd', 0), q.get('of'))
    ms = st.get('ms')
    if st.get('mode') == 'addon':
        c = coverage(st.get('map'), st.get('ks') or '')
        nw, wr = c['groups'].get('new'), st.get('wrong')
        tested, n = c['works'] + c['broken'], c['answered']
        main = _share(c['any'], n) if n >= 3 or (n and n == c['of']) else None
        parts = [('cover', 0.30, main),
                 ('ready', 0.30, _share(c['works'] + c['ready'], c['any']) if tested + c['ready'] else None),
                 ('quality', 0.15, hd), ('speed', 0.10, speed_part(ms)),
                 ('right', 0.05, 1 - wr[0] / float(wr[1]) if wr and wr[1] else None),
                 ('fresh', 0.05, _share(nw['any'], nw['answered']) if nw else None), ('unique', 0.05, dup)]
        if not c['any']:
            hold(0, 'none')
        elif not tested and not c['ready']:
            hold(69, 'notest')
        if c['any'] and main is not None and main < 0.5:
            hold(49, 'narrow')
    elif st.get('mode') == 'guide':
        g = st.get('guide')
        main = (_share(g[0], g[1]) if g[1] else 0.0) if g else None
        tested = n = g[1] if g else 0
        exact = True
        parts = [('fresh', 0.80, main), ('size', 0.20, _clamp(math.log10(1 + n) / 2.5) if n else 0.0)]
    elif st.get('mode') == 'list':
        cells = cells_of(st)
        allc = total(cells.values())
        tested = n = allc['tested']
        exact = bool(allc['found']) and tested == allc['found'] and not st.get('more')
        known = [cells[k] for k in KINDS if k in cells and cells[k]['tested']]
        main = _share(sum(c['found'] * c['works'] / float(c['tested']) for c in known), sum(c['found'] for c in known))
        fr = st.get('fresh')
        parts = [('works', 0.45, main),
                 ('size', 0.15, _clamp(math.log10(1 + allc['found']) / 3.5) if allc['found'] > 1 else None),
                 ('quality', 0.15, hd), ('speed', 0.10, speed_part(ms)),
                 ('fresh', 0.05, None if fr is None else 1.0 if fr < 30 else 0.6 if fr < 365 else 0.3), ('unique', 0.10, dup)]
        if tested and not allc['works']:
            hold(0, 'none')
        elif tested >= 8 and main < 0.5:
            hold(49, 'broken')
        elif tested and main < 0.85:
            hold(84, 'some')
        if not exact and (tested < 8 or 2 * sum(c.get('skip') or 0 for c in cells.values()) > allc['found']):
            hold(69, 'few')
    out = [{'k': k, 'w': w, 'v': None if v is None else rnd(v * 100) / 100.0} for k, w, v in parts]
    known = [p for p in out if p['v'] is not None]
    w = 0
    for p in known:
        w += p['w']
    if main is None or not w:
        return {'score': None, 'conf': 'low', 'parts': out, 'cap': ''}
    if not tested:
        hold(84, 'notest')
    if st.get('partial'):
        hold(84, 'partial')
    raw = 0
    for p in known:
        raw += p['w'] * p['v']
    raw = rnd(100 * raw / w + 1e-9)
    return {'score': min(raw, top[0]), 'parts': out, 'cap': top[1] if raw > top[0] else '',
            'conf': 'high' if exact or (w >= 0.75 and n >= 30) else 'mid' if w >= 0.5 and n >= 10 else 'low'}


def level(s):
    return -1 if s is None else 3 if s >= 85 else 2 if s >= 70 else 1 if s >= 50 else 0


# ---------------------------------------------------------------- names
_EXT = re.compile(r'\.(mkv|mp4|avi|m4v|mov|ts|webm|wmv|flv)$')
_CUT = re.compile(r'(?a:\bs\d{1,2} ?e\d{1,3}\b|\b\d{1,2}x\d{2,3}\b|\b(?:2160p|1080p|720p|576p|480p|4k|uhd|fhd|hdr|bluray|blu-ray|'
                  r'web-?dl|webrip|bdrip|brrip|hdtv|dvdrip|x26[45]|h ?26[45]|hevc)\b)|עונה|(?a:פרק \d)|сезон|серия')


def title_key(name):
    """"Show S01E02 1080p" -> "show": one key per film / show (a year stays with a film)"""
    s = re.sub(r'[._]', ' ', _EXT.sub('', _s(name).lower()))
    m = _CUT.search(s)
    return re.sub(r'[\W_]+', ' ', s[:m.start()] if m and m.start() > 0 else s).strip()


# ---------------------------------------------------------------- words
def num(n):
    return '{:,}'.format(rnd(n or 0))


def text(lang, key, *a):
    s = (TXT.get(lang) or TXT['en']).get(key) or TXT['en'].get(key, key)
    bits = s.split('%s')
    return ''.join(b + (_s(a[i]) if i < len(a) and i < len(bits) - 1 else '') for i, b in enumerate(bits))


def secs(ms):
    return '%.1f' % (max(1, rnd(ms / 100.0)) / 10.0) if ms < 9950 else str(rnd(ms / 1000.0))


def is_old(st):
    return bool(st) and st.get('v') != 2


def _say(lv, lang):
    """kinds by level, best first: "Excellent for films, weak for series\""""
    out = []
    for lev in (3, 2, 1, 0):
        ks = [k for k in KINDS if lv.get(k) == lev]
        if ks:
            s = text(lang, 'l%d' % lev, text(lang, 'andl' if lev >= 2 else 'and').join(text(lang, 'g_' + k) for k in ks))
            out.append(s[:1].lower() + s[1:] if out else s)
    return ', '.join(out)


def _lvl(x):
    return 3 if x >= 0.85 else 2 if x >= 0.65 else 1 if x >= 0.5 else 0


def view(st, lang):
    def T(*a):
        return text(lang, *a)
    out = {'verdict': '', 'word': T('wn'), 'level': -1, 'rows': [], 'foot': ''}
    if not st or is_old(st) or st.get('err'):
        out['verdict'] = T('never' if not st else 'old' if is_old(st) else 'err')
        return out
    out['level'] = level(st.get('score'))
    out['word'] = T('wn') if out['level'] < 0 else T('w%d' % out['level'])

    def row(k, label, value, pct=None, pct2=None):
        if len(out['rows']) < 4:
            out['rows'].append({'k': k, 'label': label, 'value': value, 'pct': None if pct is None else rnd(pct * 100),
                                'pct2': None if pct2 is None else rnd(pct2 * 100)})

    def size(n):
        return T('least', num(n)) if st.get('more') else num(n)
    lv, mode, q = {}, st.get('mode'), st.get('q') or {}
    if mode == 'addon':
        c = coverage(st.get('map'), st.get('ks') or '')
        known = c['works'] + c['ready'] + c['broken'] > 0
        for k in KINDS:
            p = c['per'].get(k)
            if not p or not p['answered']:
                continue
            good, a = p['works'] + p['ready'], float(p['answered'])
            row(k, T(k), T('of', p['any'], p['answered']), p['any'] / a, good / a if known else None)
            if p['answered'] >= 3 or p['answered'] == p['of']:
                lv[k] = min(3 if c['works'] else 2, _lvl((p['any'] + (good if known else p['any'])) / 2.0 / a))
        out['verdict'] = T('stopped' if st.get('partial') else 'err') if not c['answered'] or st.get('score') is None else \
            T('none') if not c['any'] else T('links') if not known else _say(lv, lang) or T('stopped')
        out['foot'] = T('f_titles', c['answered'], c['of'])
    elif mode == 'guide':
        g = st.get('guide') or [0, 0]
        s = g[0] / float(g[1]) if g[1] else 0
        out['verdict'] = T('guide' if s >= 0.7 else 'guide1' if s > 0 else 'guide0')
        row('guide', T('guide_r'), T('of', num(g[0]), num(g[1])), s)
    elif mode == 'cat':
        out['verdict'] = T('cat')
        for k in KINDS:
            if (st.get('cat') or {}).get(k):
                row(k, T(k), size(st['cat'][k]))
    else:
        cells = cells_of(st)
        ks = [k for k in KINDS if k in cells]
        allc = total(cells.values())
        for k in sorted(ks, key=lambda x: -cells[x]['found'])[:2 if q.get('of') else 3]:
            c = cells[k]
            e = estimate(c)
            f = size(c['found'])
            if e:
                row(k, T(k), T('of', num(e['lo']) if e['lo'] == e['hi'] else num(e['lo']) + '-' + num(e['hi']), f), e['mid'] / float(c['found']))
            else:
                row(k, T(k), T('f_files', num(c['tested']), f) if c['tested'] else T('nt', f))
        for k in ks:
            e = estimate(cells[k])
            if e:
                lv[k] = _lvl(e['mid'] / float(cells[k]['found'] - (cells[k].get('skip') or 0)))
        if not allc['found']:
            out['verdict'] = T('none')
        elif not allc['tested']:
            out['verdict'] = T('stopped' if st.get('partial') else 'untested')
        elif allc['found'] == 1:
            out['verdict'] = T(('one' if 'radio' in cells else 'l2') if allc['works'] else 'one0', T('g_' + ks[0]))
        else:
            out['verdict'] = _say(lv, lang) or T('stopped' if st.get('partial') else 'most')
        if allc['found'] > 1 and allc['tested']:
            out['foot'] = T('all', num(allc['found'])) if allc['tested'] == allc['found'] and not st.get('more') else T('f_files', num(allc['tested']), size(allc['found']))
    if q.get('of'):
        row('quality', T('quality'), T('hd7' if q.get('sd') else 'hd', rnd(100.0 * q['hd'] / q['of'])), q['hd'] / float(q['of']))
    if st.get('ms') is not None:
        row('speed', T('speed'), T('sec', secs(st['ms'])), speed_part(st['ms']))
    return out


# ---------------------------------------------------------------- all sources together (old checks are only counted)
def overall(lst):
    o = {'on': 0, 'checked': 0, 'old': 0, 'failed': 0, 'lists': {}, 'union': 0, 'of': 0, 'best': {}}
    have, ask = set(), set()
    for s in lst or []:
        if not s or s.get('on') is False:
            continue
        o['on'] += 1
        st = s.get('check')
        if not st:
            continue
        if is_old(st) or st.get('err'):
            o['old' if is_old(st) else 'failed'] += 1
            continue
        o['checked'] += 1
        if st.get('mode') == 'list':
            for k, c in cells_of(st).items():
                e = estimate(c)
                t = o['lists'].setdefault(k, {'found': 0, 'lo': 0, 'hi': 0, 'more': False})
                t['found'] += c['found']
                t['lo'] += e['lo'] if e else c['works']
                t['hi'] += e['hi'] + (c.get('skip') or 0) if e else c['found'] - c['broken']
                t['more'] = t['more'] or bool(st.get('more'))
        elif st.get('mode') == 'addon' and st.get('set') == SET_V:
            ask |= set(i for i, c in enumerate(_s(st.get('map'))) if c not in '-x')
            have |= set(i for i, c in enumerate(_s(st.get('map'))) if c in '123')
        if st.get('mode') == 'addon' and not st.get('ks'):
            per = coverage(st.get('map'))['per']
            for k in ('movie', 'series'):
                p = per.get(k)
                if not p or p['answered'] < 5 or not p['any']:
                    continue
                v = (p['any'] + p['works'] + p['ready']) / float(p['answered'])
                if k not in o['best'] or v > o['best'][k]['v']:
                    o['best'][k] = {'v': v, 'name': _s(s.get('name'))}
    o['union'], o['of'] = len(have), len(ask)
    return o


def only(st, others):
    """titles of SET that no other source has a link for (None = nothing to compare with)"""
    if not st or st.get('set') != SET_V or not st.get('map'):
        return None
    maps = [x['map'] for x in others or [] if x and x is not st and x.get('v') == 2 and x.get('set') == SET_V and x.get('map')]
    if not maps:
        return None
    return len([1 for i, c in enumerate(st['map']) if c in '123' and not any(i < len(m) and m[i] in '123' for m in maps)])
