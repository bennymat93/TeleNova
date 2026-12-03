# -*- coding: utf-8 -*-
"""7.1.1 Kodi telescope: Real-Debrid top-3 pre-verify (realdebrid.RealDebrid.precheck). Mocked HTTP, no network.
Rules checked: only the top 3 rows, addMagnet -> info -> DELETE always (also on error / cancel), never selectFiles,
rate gap + per-minute cap, stop on busy / account answers, memory verdicts hide refused / gone rows.
Run: python t_rd_precheck.py"""
import importlib
import io
import os
import sys
import time

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'plugin.video.telescope'))
RD = importlib.import_module('resources.lib.realdebrid')
bad = []


def check(c, what):
    print(('ok   ' if c else 'FAIL ') + what)
    if not c:
        bad.append(what)


class Resp(object):
    def __init__(self, code, body):
        import json
        self.status_code = code
        self.content = json.dumps(body).encode() if body is not None else b''
        self._b = body

    def json(self):
        return self._b


class FakeHTTP(object):
    """script: hash -> {'add': (code, body), 'status': [...]}; records every call"""
    def __init__(self, script, raise_info=False):
        self.script, self.calls, self.raise_info = script, [], raise_info
        self.headers = {}
        self.ids = {}

    def request(self, method, url, data=None, timeout=None, headers=None):
        path = url.split('/rest/1.0', 1)[1]
        self.calls.append((method, path, timeout))
        if path.startswith('/torrents/addMagnet'):
            h = data['magnet'].split('btih:')[1][:40]
            sc = self.script[h]
            if sc.get('add'):
                return Resp(*sc['add'])
            tid = 'T' + h[:4]
            self.ids[tid] = list(sc.get('status') or ['waiting_files_selection'])
            return Resp(201, {'id': tid})
        if path.startswith('/torrents/info/'):
            if self.raise_info:
                raise RD.requests.ConnectionError('boom')
            st = self.ids[path.rsplit('/', 1)[1]]
            s = st.pop(0) if len(st) > 1 else st[0]
            return Resp(200, {'status': s, 'files': [{'id': 1, 'path': '/Film.2020.1080p.mkv', 'bytes': 1}]})
        if path.startswith('/torrents/delete/'):
            return Resp(204, None)
        return Resp(404, {'error': 'x'})


def mk(script, **kw):
    rd = RD.RealDebrid({'rd_token': 'x' * 52}, lambda k, v: None, lambda m: None)
    rd.http = FakeHTTP(script, **kw)
    rd.PRE_GAP = 0.05
    return rd


def H(n):
    return ('%x' % n) * 40


def rows(*hs):
    return [{'doc_id': 'rd:%s:0' % h, 'url': 'https://t.example/resolve/realdebrid/K/%s/0/f.mkv' % h} for h in hs]


def wait_idle(rd, t=5):
    end = time.time() + t
    while rd._pre_state()['busy'] and time.time() < end:
        time.sleep(0.02)


# 1: top 3 only, verdicts, delete each, no selectFiles, 3 s timeouts
h1, h2, h3, h4 = H(1), H(2), H(3), H(4)
rd = mk({h1: {'status': ['waiting_files_selection']}, h2: {'add': (451, {'error_code': 35, 'error': 'infringing_file'})},
         h3: {'status': ['magnet_conversion', 'magnet_error']}, h4: {}})
RD.RealDebrid.PRE_CONV = 1.0
out = rd.precheck(rows(h1, h2, h3, h4))
check(len(out) == 4, 'first listing keeps every row (no verdicts yet)')
wait_idle(rd)
paths = [c[1] for c in rd.http.calls]
check(not any('selectFiles' in p for p in paths), 'selectFiles is never called')
adds = [p for p in paths if 'addMagnet' in p]
check(len(adds) == 3, 'only the top 3 rows are added (%d)' % len(adds))
dels = [p for p in paths if 'delete' in p]
check(len(dels) == 2 and not rd._pre_state()['ids'], 'every added torrent deleted at once (%d)' % len(dels))
check(all(c[2] == 3.0 for c in rd.http.calls), 'every call has a 3 s timeout')
check(rd.pre_verdict(h1) == 'meta' and rd.pre_verdict(h2) == 'removed' and rd.pre_verdict(h3) == 'gone',
      'verdicts meta / removed / gone')
out = rd.precheck(rows(h1, h2, h3, h4), start=False)
check([hash_ for hash_ in (RD.hash_of(c) for c in out)] == [h1, h4] and out[0].get('rd_pre') == 'meta',
      'refused / gone rows left out, meta tagged')

# 2: error inside -> still deleted
rd = mk({h1: {}}, raise_info=True)
rd.precheck(rows(h1))
wait_idle(rd)
check(any('delete' in c[1] for c in rd.http.calls) and rd.pre_verdict(h1) == 'slow', 'deleted even when info fails')

# 3: cancel before the 2nd add; the first still deleted
rd = mk({h1: {}, h2: {}, h3: {}})
rd.PRE_GAP = 0.5
rd.precheck(rows(h1, h2, h3))
time.sleep(0.2)
rd.precheck_cancel()
wait_idle(rd)
adds = [c for c in rd.http.calls if 'addMagnet' in c[1]]
check(len(adds) == 1 and any('delete' in c[1] for c in rd.http.calls), 'cancel stops new adds, the added one deleted')

# 4: rate gap + per-minute cap
rd = mk(dict((H(i), {}) for i in range(1, 10)))
rd.PRE_GAP, rd.PRE_PER_MIN = 0.1, 4
for grp in ((1, 2, 3), (4, 5, 6)):
    rd.precheck(rows(*[H(i) for i in grp]))
    wait_idle(rd)
adds = [c for c in rd.http.calls if 'addMagnet' in c[1]]
check(len(adds) == 4, 'per-minute cap holds (%d adds)' % len(adds))
st = rd._pre_state()
gaps = [b - a for a, b in zip(st['adds'], st['adds'][1:])]
check(all(g >= 0.09 for g in gaps), 'gap between adds respected')

# 5: busy (21) stops for 5 min; account (8) stops the session
rd = mk({h1: {'add': (503, {'error_code': 21})}, h2: {}})
rd.precheck(rows(h1, h2))
wait_idle(rd)
check(len([c for c in rd.http.calls if 'addMagnet' in c[1]]) == 1 and rd._pre_state()['stop_until'] > time.time() + 200,
      'too many active downloads -> stop 5 min')
rd = mk({h1: {'add': (401, {'error_code': 8})}, h2: {}})
rd.precheck(rows(h1, h2))
wait_idle(rd)
check(rd._pre_state()['off'] and len(rd.http.calls) == 1, 'account answer -> checks off for the session')

# 6: owned rows and the setting
rd = mk({h1: {}})
r = rows(h1)
r[0]['rd_owned'] = True
rd.precheck(r)
wait_idle(rd)
check(not rd.http.calls, 'a row already in the account is not added')
rd = mk({h1: {}})
rd.s['rd_precheck'] = False
rd.precheck(rows(h1))
wait_idle(rd)
check(not rd.http.calls, 'setting rd_precheck off -> nothing')

print('\n%s' % ('ALL OK' if not bad else 'FAILED: %d' % len(bad)))
sys.exit(1 if bad else 0)
