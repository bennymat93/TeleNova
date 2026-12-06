# -*- coding: utf-8 -*-
"""6.7.5 (D6): Real-Debrid links open sooner (telescope realdebrid.py):
 - the size question (HEAD) at a debrid service's own file: skipped when it cannot change the answer, else 1.5 s
 - a link resolved in the last 5 minutes is not resolved again; forget() after a playback error
 - a torrent is looked at every 0.3 s (was 0.5 / 0.7)
No network: a scripted HTTP session. No key is used or printed. Run: python t_rd_resolve.py"""
import io
import os
import sys

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'plugin.video.telescope'))
from resources.lib import realdebrid as RD  # noqa: E402

bad = []
GB = 1024 ** 3


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


class Resp(object):
    def __init__(self, status=200, headers=None, data=None, url=None):
        self.status_code, self.headers, self._data, self.url = status, headers or {}, data, url
        self.content = b'x' if data is not None else b''

    def json(self):
        return self._data

    def close(self):
        pass


class Http(object):
    """redirects: {asked url: Location}; sizes: {final url: Content-Length}; api: path -> answers in order"""

    def __init__(self):
        self.redirects, self.sizes, self.api, self.calls = {}, {}, {}, []
        self.headers = {}
        self.limits = []

    def get(self, url, **kw):
        self.calls.append(('GET', url))
        loc = self.redirects.get(url)
        return Resp(302, {'Location': loc}) if loc else Resp(404)

    def head(self, url, **kw):
        self.calls.append(('HEAD', url))
        self.limits.append(kw.get('timeout'))
        return Resp(200, {'Content-Length': str(self.sizes.get(url, 0))}, url=url)

    def request(self, method, url, data=None, **kw):
        path = url.split('/rest/1.0', 1)[-1]
        self.calls.append((method, path))
        for prefix, answers in self.api.items():
            if path.startswith(prefix):
                a = answers.pop(0) if len(answers) > 1 else answers[0]
                return Resp(200, data=a)
        return Resp(200, data={})

    def n(self, method, part=''):
        return len([c for c in self.calls if c[0] == method and part in c[1]])


def make():
    rd = RD.RealDebrid({'rd_token': 'test-token', 'rd_enabled': True}, lambda k, v: None, lambda m: None)
    rd.http = Http()
    return rd


ADDON = 'https://addon.example/resolve/realdebrid/abc/1'
RDFILE = 'https://42-4.download.real-debrid.com/d/ABCDEF/Some.Film.2019.mkv'
OTHER = 'https://files.example.net/get/Some.Film.2019.mkv'
cand = {'url': ADDON, 'file': 'Some.Film.2019.mkv', 'size': 4 * GB}

check(RD.RealDebrid.download_host(RDFILE) and RD.RealDebrid.download_host('https://x.rdb.so/f.mkv') and
      not RD.RealDebrid.download_host(OTHER) and not RD.RealDebrid.download_host(ADDON) and
      not RD.RealDebrid.download_host('') and not RD.RealDebrid.download_host('https://real-debrid.com.evil.example/f.mkv'),
      'download_host: a debrid service\'s own file, nothing else')

# ------------------------------------------------------------------ the size question
rd = make()
rd.http.redirects[ADDON] = RDFILE
check(rd.resolve(dict(cand, size=0)) == RDFILE and rd.http.n('HEAD') == 0 and rd.http.n('GET') == 1,
      'a redirect to Real-Debrid\'s own file, no size promised: one request, no HEAD (it could not change the answer)')
rd = make()
rd.http.redirects[ADDON] = RDFILE
rd.http.sizes[RDFILE] = 4 * GB
check(rd.resolve(cand) == RDFILE and rd.http.n('HEAD') == 1 and rd.http.limits == [1.5],
      'the same with a promised size: the HEAD stays (6.7.2 rule) but waits 1.5 s at most (was 4)')
rd = make()
rd.http.redirects[ADDON] = RDFILE
rd.http.sizes[RDFILE] = 2 * 1048576
try:
    rd.resolve(cand)
    check(False, 'a 2 MB file at Real-Debrid where 4 GB were promised is refused')
except RD.RDError as exc:
    check('tiny' in str(exc), 'a 2 MB file at Real-Debrid where 4 GB were promised is still refused (%s)' % exc)
rd = make()
rd.http.redirects[ADDON] = OTHER
rd.http.sizes[OTHER] = 4 * GB
check(rd.resolve(cand) == OTHER and rd.http.n('HEAD') == 1 and rd.http.limits == [4],
      'a redirect to another host is asked for its size as before (4 s)')
rd = make()
rd.http.redirects[ADDON] = OTHER
rd.http.sizes[OTHER] = 3 * 1048576
try:
    rd.resolve(cand)
    check(False, 'a 3 MB file where a film was promised is refused')
except RD.RDError as exc:
    check('placeholder' in str(exc), 'a 3 MB file where a film was promised is still refused (%s)' % exc)
rd = make()
rd.http.redirects[ADDON] = 'https://addon.example/videos/failed_infringement_v2.mp4'
try:
    rd.resolve(cand)
    check(False, 'the add-on\'s stand-in video is refused')
except RD.RDError as exc:
    check('placeholder' in str(exc), 'the add-on\'s stand-in video is still refused (%s)' % exc)

# ------------------------------------------------------------------ resolved a moment ago
rd = make()
rd.http.redirects[ADDON] = RDFILE
first = rd.resolve(cand)
second = rd.resolve(dict(cand))
check(first == second == RDFILE and rd.http.n('GET') == 1, 'the same link twice within 5 minutes: resolved once')
check(rd.RESOLVED_TTL == 300, 'kept for 5 minutes')
rd.resolve(cand, {'season': 1, 'episode': 2})
check(rd.http.n('GET') == 2, 'another episode of the same pack is its own entry')
check(rd.forget({'url': ADDON}) is True and rd.forget({'url': ADDON}) is False, 'forget() drops the link (every episode of it)')
rd.resolve(cand)
check(rd.http.n('GET') == 3, 'after forget() the link is resolved anew')
real_time = RD.time.time
try:
    RD.time.time = lambda: real_time() + 301
    rd.resolve(cand)
finally:
    RD.time.time = real_time
check(rd.http.n('GET') == 4, 'after 5 minutes it is resolved anew')
rd = make()
for _ in range(2):
    try:
        rd.resolve(cand)
    except RD.RDError:
        pass
check(rd.http.n('GET') == 2 and not getattr(rd, '_resolved', {}), 'a failure is never kept')
rd = make()
for i in range(rd.RESOLVED_MAX + 20):
    rd._resolved_put('k%d|None|None' % i, 'https://x/%d' % i)
check(len(rd._resolved) == rd.RESOLVED_MAX, 'the memory of resolved links is bounded (%d)' % rd.RESOLVED_MAX)
check(rd.resolve.__doc__ and rd._resolved_key({}, None) == '', 'a candidate without a link has no entry')

# ------------------------------------------------------------------ polling a torrent
rd = make()
rd.http.api = {
    '/torrents/addMagnet': [{'id': 'T1'}],
    '/torrents/info/T1': [{'status': 'magnet_conversion'}, {'status': 'magnet_conversion'},
                          {'status': 'waiting_files_selection', 'files': [{'id': 1, 'path': '/Film.mkv', 'bytes': 5 * GB}]},
                          {'status': 'queued'}, {'status': 'downloading'},
                          {'status': 'downloaded', 'links': ['https://real-debrid.com/d/XYZ']}],
    '/torrents/selectFiles': [{}],
    '/unrestrict/link': [{'download': RDFILE}],
}
naps = []
real_sleep = RD.time.sleep
try:
    RD.time.sleep = naps.append
    url = rd.resolve({'rd': {'hash': 'a' * 40}, 'file': 'Film.mkv', 'size': 5 * GB})
finally:
    RD.time.sleep = real_sleep
check(url == RDFILE, 'a cached torrent by its hash resolves')
check(naps == [0.15, 0.15, 0.15, 0.15], 'the torrent is looked at every 0.15-0.3 s (9.4.2): %s' % naps)
check(rd.http.n('DELETE') == 0, 'a torrent that resolved is not deleted')
check(rd.POLL[0] == 0.15 and max(rd.POLL) <= 0.5 and rd.resolve({'rd': {'hash': 'a' * 40}}) == RDFILE and
      rd.http.n('POST', 'addMagnet') == 1, 'and pressing it again within 5 minutes adds no second torrent')

src = io.open(os.path.join(HERE, '..', 'plugin.video.telescope', 'resources', 'lib', 'realdebrid.py'), encoding='utf-8').read()
check('time.sleep(0.7)' not in src and 'time.sleep(0.5)' not in src, 'no 0.5 / 0.7 s pause is left in the resolver')
svc = io.open(os.path.join(HERE, '..', 'plugin.video.telescope', 'resources', 'lib', 'service.py'), encoding='utf-8').read()
rt = io.open(os.path.join(HERE, '..', 'plugin.video.telescope', 'resources', 'lib', 'router.py'), encoding='utf-8').read()
check("if method == 'rd_forget':" in svc and "rpc.call('rd_forget'" in rt,
      'a link Kodi could not play is forgotten (service RPC rd_forget, called by router._play_chain)')

# 9.4.2: an uncached torrent (still queued/downloading 1.5 s after selectFiles) fails fast and is deleted
import itertools as _it
_clock = _it.count(1000.0, 0.4)
_real_time = RD.time.time
RD.time.time = lambda: next(_clock)
RD.time.sleep = lambda s: None
try:
    rd2 = make()
    rd2.http.api = {'/torrents/addMagnet': [{'id': 'U1'}],
                    '/torrents/info/U1': [{'status': 'waiting_files_selection',
                                           'files': [{'id': 1, 'path': '/F.mkv', 'bytes': GB}]}]
                    + [{'status': 'downloading'}] * 30,
                    '/torrents/selectFiles': [{}]}
    err = ''
    try:
        rd2.resolve({'rd': {'hash': 'b' * 40}, 'file': 'F.mkv', 'size': GB})
    except Exception as e:
        err = str(e)
    check('not cached' in err and rd2.http.n('DELETE') == 1 and rd2.http.n('GET', 'info') <= 6,
          'uncached torrent fails fast and is deleted (9.4.2): %r, %d info calls' % (err, rd2.http.n('GET', 'info')))
finally:
    RD.time.time = _real_time
    RD.time.sleep = real_sleep
check(RD.RealDebrid.API_S <= 5, 'one RD API call is capped at 5 s (9.4.2)')

print('FAILED: %d' % len(bad) if bad else 'ALL OK (0 failed)')
sys.exit(1 if bad else 0)

