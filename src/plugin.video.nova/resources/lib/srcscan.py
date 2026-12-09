# -*- coding: utf-8 -*-
"""The source check itself (twin of web/srcscan.js): asks a source, tests what may be tested, returns the small stat of
srcstat.py. Everything from outside is passed in, so the tests run it with mocks. Python 3.8, no Kodi.

scan(src, fetch_text, gather, probe, ...) -> stat (never raises)
  fetch_text(url, headers=None) -> str, an HTTP error carries .code (and .headers)      probe(url) -> dict (url|Header=value)
Manners: one gate per host (a few calls at a time, a pause between them), 429 / Retry-After obeyed, no magnet and no
debrid link is ever requested, ends early on stop(), on playing() and at the time budget (stat['partial'])."""
import json
import re
import threading
import time
from urllib.parse import quote, urlparse

try:
    from . import srcstat as S
except ImportError:                     # the tests load this folder directly
    import srcstat as S

BUDGET, OWN_TITLES, PAGES, MAX_HOLD = 150.0, 20, 40, 30.0
_s = S._s


def fnv(s):
    h = 2166136261
    for ch in s:
        h = ((h ^ ord(ch)) * 16777619) & 0xffffffff
    out = ''
    while True:
        h, r = divmod(h, 36)
        out = '0123456789abcdefghijklmnopqrstuvwxyz'[r] + out
        if not h:
            return out


def _median(lst, q=0.5):
    s = sorted(lst)
    return s[min(len(s) - 1, int(len(s) * q))] if s else None


def _q(s):
    return quote(_s(s), safe="!'()*-._~")


class Run(object):
    """one check: clock, budget, stop reasons and the gate per host"""

    def __init__(self, fetch_text, probe, stop=None, playing=None, clock=None, sleep=None, budget=None, gap=0.12, per=3, conc=6, on_step=None, seed=None):
        self.fetch, self.probe_fn, self._stop, self._playing = fetch_text, probe, stop, playing
        self.clock, self.sleep = clock or time.time, sleep or time.sleep
        self.t0, self.budget, self.gap, self.per, self.conc = self.clock(), budget or BUDGET, gap, per, conc
        self.on_step, self.seed = on_step, seed or int(self.t0 * 1000) % 4294967291 or 1
        self.lock, self.hosts, self.ms, self.limited, self.most = threading.Lock(), {}, [], False, 0

    def reason(self):
        if self._stop and self._stop():
            return 'stop'
        if self._playing and self._playing():
            return 'play'
        return 'time' if self.clock() - self.t0 > self.budget else ''

    def stop(self):
        return bool(self.reason())

    def step(self, done, of, found=0):
        if self.on_step:
            try:
                self.on_step(done, of, found)
            except Exception:
                pass

    def _host(self, url):
        with self.lock:
            return self.hosts.setdefault(urlparse(_s(url)).netloc.lower(), {'sem': threading.Semaphore(self.per), 'next': 0.0})

    def gate(self, url, fn):
        """-> (answer, seconds) or (None, 0) when the check was stopped while waiting"""
        h = self._host(url)
        with h['sem']:
            while True:
                if self.stop():
                    return None, 0
                with self.lock:
                    wait = h['next'] - self.clock()
                    if wait <= 0:
                        h['next'] = self.clock() + self.gap
                        break
                self.sleep(min(wait, 0.5))
            t = self.clock()
            return fn(), self.clock() - t

    def hold(self, url, s):
        h = self._host(url)
        with self.lock:
            h['next'] = max(h['next'], self.clock() + s)

    def pool(self, rows, conc, fn, stop=None):
        queue, busy, stop = list(rows), [0], stop or self.stop

        def work():
            while True:
                with self.lock:
                    if not queue:
                        return
                    x = queue.pop(0)
                    busy[0] += 1
                    self.most = max(self.most, busy[0])
                try:
                    if stop():
                        return
                    fn(x)
                except Exception:
                    pass
                finally:
                    with self.lock:
                        busy[0] -= 1
        ths = [threading.Thread(target=work, daemon=True) for _ in range(min(conc, len(queue)))]
        for t in ths:
            t.start()
        for t in ths:
            t.join()

    def ask(self, url):
        """one JSON answer, asked again once when it did not come -> ('ok', json, ms) | ('none', None, ms) | ('fail', None, 0)"""
        for n in (0, 1):
            t = self.clock()
            try:
                x, sec = self.gate(url, lambda: self.fetch(url))
                if x is None:
                    break
                return 'ok', json.loads(x), S.rnd(sec * 1000)
            except Exception as e:
                code = int(getattr(e, 'code', 0) or 0)
                if code == 404:
                    return 'none', None, S.rnd((self.clock() - t) * 1000)
                if code in (429, 503):
                    wait = _retry_after(e)
                    if n or wait > MAX_HOLD:
                        self.limited = True
                        break
                    self.hold(url, wait)
                elif 400 <= code < 500:
                    break
        return 'fail', None, 0

    def probe_all(self, rows, on_one):
        """real tests; a timeout or a server error is judged only after a second try, when the first round is over"""
        again = []

        def why(p):
            return 'no_answer' if not p else 'timeout' if p.get('timeout') else 'placeholder' if p.get('placeholder') else 'dns' if p.get('dns') else \
                'cors' if p.get('opaque') else 'no_answer' if p.get('error') else 'http_%d' % int(p.get('status') or 0)

        def one(r, last):
            sec = 0
            try:
                p, sec = self.gate(r['url'], lambda: self.probe_fn(r.get('purl') or r['url']))
            except Exception:
                p = {'error': True}
            if (not p or p.get('error') or p.get('timeout')) and self.stop():
                return                                  # cut off, not an answer
            v = S.verdict(p)
            if p and p.get('status') == 429:
                self.hold(r['url'], min(MAX_HOLD, float(p.get('retryAfter') or 5)))
            if v == 'retry' and not last:
                again.append(r)
                return
            if v == 'retry':
                v = 'broken' if p.get('timeout') or int(p.get('status') or 0) >= 500 or p.get('status') == 408 else 'open'
            with self.lock:
                r['state'], r['why'] = v, '' if v == 'works' else why(p)
                if v == 'works':
                    self.ms.append(S.rnd(sec * 1000))
                on_one(r)
        self.most = 0
        self.pool(rows, self.conc, lambda r: one(r, False))
        self.pool(again, self.conc, lambda r: one(r, True))


def _retry_after(e):
    try:
        return float((getattr(e, 'headers', None) or {}).get('Retry-After') or 5)
    except (TypeError, ValueError):
        return 5.0


# ---------------------------------------------------------------- Stremio add-ons
def height_of(s):
    m = re.search(r'(?<!\w)(2160|1080|720|576|480|360)[pi]\b', s, re.I)
    return int(m.group(1)) if m else 2160 if re.search(r'\b(4k|uhd)\b', s, re.I) else 0


def _kind(t):
    return {'movie': 'movie', 'series': 'series', 'anime': 'series', 'tv': 'live', 'channel': 'live', 'radio': 'radio'}.get(t, 'other')


def _row(s):
    bh = s.get('behaviorHints') or {}
    title = _s(s.get('title') or s.get('description') or s.get('name'))
    names = [x for x in title.split('\n') if re.search(r'\.(mkv|mp4|avi|m4v|ts|webm)\b', x, re.I)]
    f = _s(bh.get('filename')) or (names[-1] if names else '')
    url, ih = _s(s.get('url')), _s(s.get('infoHash')).lower()
    hx = re.search(r'[a-f0-9]{40}', url, re.I)
    key = ih or (hx.group(0).lower() if hx else '') or f.lower() or re.sub(r'#.*$', '', url).rstrip('/').lower()
    return {'url': url or 'magnet:?xt=urn:btih:' + ih, 'label': _s(s.get('name')) + ' ' + _s(bh.get('bingeGroup')), 'name': title, 'file': f, 'key': fnv(key)}


def _addon(src, base, run, st, matcher, weak, bg):
    man = json.loads(run.fetch(base + '/manifest.json'))
    res = [r for r in ({'name': r} if isinstance(r, str) else r or {} for r in man.get('resources') or []) if r.get('name') == 'stream']
    res = res[0] if res else None
    types = (res or {}).get('types') or man.get('types') or []
    pre = [_s(x) for x in (res or {}).get('idPrefixes') or man.get('idPrefixes') or []]
    cats = [c for c in man.get('catalogs') or [] if isinstance(c, dict) and c.get('type') and c.get('id')]

    def takes(p):
        return not pre or any(p.startswith(x) or x.startswith(p) for x in pre)

    def can(c, n):
        return any((e or {}).get('name') == n for e in c.get('extra') or []) or n in (c.get('extraSupported') or [])
    opened = [c for c in cats if not any((e or {}).get('isRequired') for e in c.get('extra') or []) and not c.get('extraRequired')]
    st['title'] = _s(man.get('name'))[:120]
    st['meta'] = {'name': _s(man.get('name'))[:60], 'types': [_s(x) for x in types[:6]], 'search': any(can(c, 'search') for c in cats)}
    # the fixed set when the add-on takes imdb / Kitsu ids, else a random sample of its own catalogues
    fixed = bool(res) and (takes('tt') or takes('kitsu:')) and (not types or any(x in types for x in ('movie', 'series', 'anime')))
    metas, ended = {}, [bool(opened)]

    def catalogs(until):
        left, pages = [{'c': c, 'skip': 0, 'done': False} for c in opened], 0
        while any(not x['done'] for x in left):
            for x in [y for y in left if not y['done']]:
                if run.stop() or run.limited or run.clock() > until or pages >= PAGES:
                    ended[0] = False
                    return
                pages += 1
                a, j, _ = run.ask('%s/catalog/%s/%s%s.json' % (base, _q(x['c']['type']), _q(x['c']['id']), '/skip=%d' % x['skip'] if x['skip'] else ''))
                rows, was = (j or {}).get('metas') or [], len(metas)
                if a == 'fail':
                    ended[0] = False
                for m in rows:
                    if m and m.get('id'):
                        metas.setdefault(_s(m['id']), {'id': _s(m['id']), 'type': _s(m.get('type') or x['c']['type']), 'name': _s(m.get('name'))})
                x['skip'] += len(rows)
                x['done'] = not rows or not can(x['c'], 'skip') or len(metas) == was
                run.step(pages, 0, len(metas))
    if not fixed:
        catalogs(run.t0 + run.budget * (0.4 if res else 1))
    if res and (fixed or metas):
        if fixed:
            titles = []
            for i, x in enumerate(S.SET):
                k = S.kind_at(i)
                t = {'i': i, 'kind': k, 'type': k, 'id': x[0] if takes('tt') else x[4] if len(x) > 4 else '', 'name': x[1], 'year': x[2],
                     'known': x[3] not in ('il', 'ru', 'ko', 'zh', 'anime')}
                if types and k not in types and 'anime' in types and t['id'].startswith('kitsu'):
                    t['type'] = 'anime'
                t['skip'] = not t['id'] or (bool(types) and t['type'] not in types) or (weak and i >= S.SET_WEAK)
                titles.append(t)
            st['set'] = S.SET_V
        else:
            titles = [dict(x, i=i, skip=False) for i, x in enumerate(S.pick([dict(m, kind=_kind(m['type'])) for m in metas.values()], 8 if weak else OWN_TITLES, run.seed))]
            st['ks'] = ''.join({'movie': 'm', 'series': 's', 'live': 'l', 'radio': 'r'}.get(x['kind'], 'o') for x in titles)
        mp, todo, rows, per, ms, why, done, fails = ['-'] * len(titles), [x for x in titles if not x['skip']], [], [], [], {}, [0], [0]

        def count(k):
            if k:
                why[k] = why.get(k, 0) + 1

        def one(ti):
            tid = ti['id']
            if not fixed and ti['kind'] == 'series':        # an add-on's own show: its first real episode
                _, j, _ = run.ask('%s/meta/%s/%s.json' % (base, _q(ti['type']), _q(tid)))
                v = [x for x in ((j or {}).get('meta') or {}).get('videos') or [] if x and x.get('id') and x.get('season') != 0]
                tid = _s(v[0]['id']) if v else tid + ':1:1' if re.match(r'tt\d+$', tid) else tid
            a, j, t = run.ask('%s/stream/%s/%s.json' % (base, _q(ti['type']), _q(tid)))
            if a == 'fail' and (run.limited or run.stop()):
                return                                      # cut off: not asked
            got = [_row(s) for s in (j or {}).get('streams') or [] if s and (s.get('url') or re.match(r'[a-f0-9]{40}$', _s(s.get('infoHash')), re.I))]
            with run.lock:
                done[0] += 1
                if a == 'fail':
                    mp[ti['i']] = 'x'
                    fails[0] += 1
                    if fails[0] >= 6:                       # it stopped answering: leave it alone
                        run.limited = True
                    return
                fails[0] = 0
                ms.append(t)
                ti['rows'] = got
                mp[ti['i']] = '1' if got else '0'
                if got:
                    per.append(len(got))
                rows.extend(got)
            run.step(done[0], len(todo), len(per))
        run.pool(todo, 1 if bg else 3, one, lambda: run.limited or run.stop())
        if run.limited and not ms:
            st['err'] = 'fetch'
            return
        # settled by the label, then at most two real tests per title
        debrid = S.is_debrid('%s %s %s' % (_s(man.get('name')), _s(man.get('description')), base), rows)
        with_rows = [x for x in titles if x.get('rows')]
        for x in with_rows:
            for r in x['rows']:
                g = S.grade(r, True, debrid)
                if g:
                    r['state'], r['why'] = g
                    count(g[1])
        for _ in (0, 1):
            todo2 = []
            for x in with_rows:
                free = [r for r in x['rows'] if not r.get('state')]
                if free and not any(r.get('state') == 'works' for r in x['rows']):
                    todo2.append(free[0])
            if run.stop():
                break
            run.probe_all(todo2, lambda r: count(r['why']))
            for r in todo2:
                r.setdefault('state', 'open')
        q, lang, wrong = {'hd': 0, 'uhd': 0, 'of': 0}, {'en': 0, 'he': 0, 'ru': 0, 'of': 0}, [0, 0]
        for x in with_rows:
            has = set(r.get('state') for r in x['rows'])
            mp[x['i']] = '3' if 'works' in has else '2' if 'ready' in has else 'b' if 'broken' in has and 'open' not in has else '1'
            h = max(height_of('%s %s %s' % (r['label'], r['name'], r['file'])) for r in x['rows'])
            if h:
                q['of'] += 1
                q['hd'] += int(h >= 1080)
                q['uhd'] += int(h >= 2160)
            if not matcher:
                continue
            codes = set(c for r in x['rows'] for c in matcher.audio_names(r['name'] + '\n' + r['file']))
            if codes:
                lang['of'] += 1
                for c in ('en', 'he', 'ru'):
                    lang[c] += int(c in codes)
            # is it the title that was asked for? only the file names of titles with one common English name can tell
            for r in [r for r in x['rows'] if r['file']][:20] if fixed and x['known'] else ():
                ep = re.search(r':(\d+):(\d+)$', x['id'])
                w = matcher.wrong(r['file'], {'kind': 'episode', 'aliases': [x['name']], 'season': int(ep.group(1)), 'episode': int(ep.group(2)), 'total_seasons': 2} if ep
                                  else {'kind': 'movie', 'aliases': [x['name']], 'year': x['year']})
                wrong[1] += 1
                wrong[0] += int(bool(w))
        st.update(map=''.join(mp), links=len(rows), why=why)
        if per:
            st['lpt'] = _median(per)
        if ms:
            st['ms'], st['slow'] = _median(ms), _median(ms, 0.9)
        if q['of'] and q['of'] * 2 >= len(per):             # named for too few of them = unknown
            st['q'] = q
        if lang['of']:
            st['lang'] = lang
        if wrong[1]:
            st['wrong'] = wrong
        st['_keys'] = {'t': 'links', 'k': list(dict.fromkeys(r['key'] for r in rows))[:4000]}
        if any(mp[x['i']] == '-' for x in todo) or run.stop():
            st['partial'] = run.reason() or 'limit'
    elif res:
        st['err'] = 'fetch'                                 # own ids only, and no catalogue could be read
    elif not metas:
        st['err'] = 'fetch' if opened else 'nosample'
    else:
        st['mode'] = 'cat'
    if fixed and not run.limited:
        catalogs(min(run.t0 + run.budget, run.clock() + run.budget * 0.2))
    if metas:
        st['cat'] = {}
        for m in metas.values():
            k = _kind(m['type'])
            st['cat'][k] = st['cat'].get(k, 0) + 1
        if not ended[0]:
            st['more'] = True


# ---------------------------------------------------------------- lists, folders, feeds, stations, guides, media servers
def _list(src, gather, run, st, matcher, weak, facade):
    g = gather()
    if g.get('unsupported'):
        st['err'] = g['unsupported']
        return
    now = run.clock()
    if g.get('xmltv') is not None:
        stops = g['xmltv']                                  # {channel: last programme end, 0 = none}
        st['mode'], st['guide'] = 'guide', [len([1 for t in stops.values() if t > now]), len(stops)]
        if stops and max(stops.values()):
            st['ahead'] = S.rnd((max(stops.values()) - now) / 86400.0)
        return
    items, found = g.get('items') or [], dict(g.get('found') or {})
    if not g.get('found'):
        for x in items:
            k = x.get('kind') if x.get('kind') in S.KINDS else 'other'
            found[k] = found.get(k, 0) + 1
    if g.get('more'):
        st['more'] = True
    st['uniq'] = dict(g.get('uniq') or {})
    if not g.get('part'):
        for k in ('movie', 'series'):
            if found.get(k):
                st['uniq'][k] = len(set(S.title_key(x.get('name')) for x in items if x.get('kind') == k))
        if found.get('series'):
            st['uniq']['episode'] = len(set(_s(x.get('name')).lower() for x in items if x.get('kind') == 'series'))
        st['_keys'] = {'t': 'titles', 'k': list(dict.fromkeys(fnv(_s(x.get('kind')) + '|' + S.title_key(x['name'])) for x in items if x.get('name')))[:5000]}
    live = [x for x in items if x.get('kind') == 'live']
    if len(live) > 1 and any(x.get('attrs') for x in live):
        st['tvg'] = [len([1 for x in live if (x.get('attrs') or {}).get('tvg-id')]), len(live)]
    q = {'hd': 0, 'uhd': 0, 'of': 0, 'sd': 1}
    for x in items:
        n = _s(x.get('name'))
        h = 0 if x.get('kind') == 'radio' else height_of(n) or next((v for k, v in (('fhd', 1080), ('hd', 720), ('sd', 480)) if re.search(r'\b%s\b' % k, n, re.I)), 0)
        if h:
            q['of'] += 1
            q['hd'] += int(h >= 720)
            q['uhd'] += int(h >= 2160)
    if q['of'] >= 3 and q['of'] * 2 >= len([1 for x in items if x.get('kind') != 'radio']):      # named for too few of them = unknown
        st['q'] = q
    if g.get('newest'):
        st['fresh'] = max(0, S.rnd((now - g['newest']) / 86400.0))
    if matcher and not g.get('part'):
        lang = {'en': 0, 'he': 0, 'ru': 0, 'of': 0}
        for x in S.pick([x for x in items if x.get('kind') in ('movie', 'series')], 500, run.seed):
            codes = matcher.audio_names(_s(x.get('name')))
            if codes:
                lang['of'] += 1
                for c in ('en', 'he', 'ru'):
                    lang[c] += int(c in codes)
        if lang['of']:
            st['lang'] = lang
    # rows a rule settles (magnet, debrid, rtmp) are counted as not tested; the sample is drawn from the rest
    why, rest, settled = {}, [], {}

    def kind(x):
        return x.get('kind') if x.get('kind') in S.KINDS else 'other'

    def count(k):
        if k:
            why[k] = why.get(k, 0) + 1
    for x in items:
        r = S.grade(x)
        if r:
            count(r[1])
            settled[kind(x)] = settled.get(kind(x), 0) + 1
        else:
            rest.append(x)
    picks = [dict(x) for x in S.pick(rest, 30 if weak else 100, run.seed)]
    done = [0]

    def one(r):
        done[0] += 1
        count(r['why'])
        run.step(done[0], len(picks))
    run.probe_all(picks, one)
    cells = S.tally(found, [x for x in picks if x.get('state')])
    st['per'] = dict((k, [c['found'], c['works'], c['broken'], c['ready']]) for k, c in cells.items())
    # what a rule settled, and the share of the sample that could not be judged: no estimate covers them
    for k, c in cells.items():
        got = [x['state'] for x in picks if x.get('state') and kind(x) == k]
        fix = 0 if g.get('part') else settled.get(k, 0)
        skip = fix + (S.rnd((c['found'] - fix) * got.count('open') / float(len(got))) if got else 0)
        if skip:
            st['per'][k].append(skip)
    st['why'] = why
    if run.ms:
        st['ms'] = _median(run.ms)
    if done[0] < len(picks):
        st['partial'] = run.reason() or 'time'
    if src.get('type') in ('m3u', 'xtream') or not facade:
        st['bad'] = [x['url'] for x in picks if x.get('state') == 'broken']


def scan(src, base, fetch_text, gather, probe, matcher=None, keys_of=None, weak=False, bg=False, facade=False, **kw):
    run = Run(fetch_text, probe, **kw)
    addon = src.get('type') == 'stremio'
    st = {'v': 2, 'at': int(run.t0 * 1000), 'mode': 'addon' if addon else 'list', 'err': '', 'partial': ''}
    if weak:
        st['weak'] = 1
    try:
        if addon:
            _addon(src, base, run, st, matcher, weak, bg)
        else:
            _list(src, gather, run, st, matcher, weak, facade)
    except Exception:
        st['err'] = 'fetch'
    st['score'], st['conf'] = None, 'low'
    if st['err']:
        st['partial'] = run.reason()
        return st
    k = st.get('_keys')
    other = keys_of(k['t']) if k and k['k'] and keys_of else None
    if other:
        st['dup'] = [len([1 for x in k['k'] if x in other]), len(k['k'])]
    sc = S.score(st)
    st['score'], st['conf'] = sc['score'], sc['conf']
    if sc['cap']:
        st['cap'] = sc['cap']
    # what an older version on the same account reads from the row: really tested links only
    c = S.coverage(st.get('map'), st.get('ks') or '') if st['mode'] == 'addon' else S.total(S.cells_of(st).values())
    st['valid'], st['broken'], st['n'] = c['works'], c['broken'], c['works'] + c['broken']
    return st


def keep(prev, new):
    """a failed or cut-off check never wipes a good one; the last score stays beside the new one"""
    good = prev and prev.get('v') == 2 and not prev.get('err') and prev.get('score') is not None
    if good and new.get('score') is None and (new.get('err') or new.get('partial')):
        return dict(prev, fail={'at': new['at'], 'err': new.get('err') or new.get('partial')})
    if good and new.get('partial') and not prev.get('partial') and new['at'] - prev['at'] < 30 * 864e5:
        return dict(prev, fail={'at': new['at'], 'err': new['partial']})
    # a trend only between two checks of the same size
    same = good and not new.get('partial') and not prev.get('partial') and bool(prev.get('weak')) == bool(new.get('weak'))
    return dict(new, was={'score': prev['score'], 'at': prev['at']}) if same and new.get('score') is not None else new


def due(lst, now_ms, days):
    """which source the quiet re-check takes next: never checked first, then the oldest (an old-kind check is due after an hour)"""
    def age(s):
        c = s.get('check')
        return now_ms - max(int(c.get('at') or 0), int((c.get('fail') or {}).get('at') or 0)) if c else 1e15
    lst = [s for s in lst or [] if s and s.get('on') is not False and s.get('type') != 'tg' and
           (age(s) > days * 864e5 or (S.is_old(s.get('check')) and age(s) > 36e5))]
    return max(lst, key=age) if lst else None
