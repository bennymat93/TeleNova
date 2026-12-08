# -*- coding: utf-8 -*-
"""7.0.3 Kodi: fast-start Range check (K1), bounded RD calls (daemon threads + Queue, 3 s), RD hash keys, the link
filter's "no silent drops" (heavy kept, hidden with reason), YouTube members-only / premiere filter, My sources
file shape + syncdoc KEYED rows, own radio stations. Fake Kodi modules, no network.
Run: python t_kodi703.py"""
import importlib
import io
import json
import os
import sys
import tempfile
import time
import types
import urllib.error

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.join(HERE, '..', 'plugin.video.nova')
TELE = os.path.join(HERE, '..', 'plugin.video.telescope')
TMP = tempfile.mkdtemp(prefix='tn_k703_')
bad = []


def check(c, what):
    print(('ok   ' if c else 'FAIL ') + what)
    if not c:
        bad.append(what)


for name in ('xbmc', 'xbmcaddon', 'xbmcgui', 'xbmcplugin', 'xbmcvfs'):
    sys.modules[name] = types.ModuleType(name)
x = sys.modules['xbmc']
x.LOGINFO, x.LOGWARNING, x.LOGERROR, x.LOGDEBUG = 1, 2, 3, 0
x.log = lambda *a, **k: None
x.getLanguage = lambda *a, **k: 'en'
x.getInfoLabel = lambda *a: ''
x.getCondVisibility = lambda *a: False
x.executebuiltin = lambda *a: None
x.Monitor = type('Monitor', (), {'abortRequested': lambda s: False, 'waitForAbort': lambda s, t=0: False})
sys.modules['xbmcaddon'].Addon = lambda *a: types.SimpleNamespace(
    getAddonInfo=lambda k: {'profile': TMP, 'path': NOVA, 'version': '7.0.3'}.get(k, ''), getSetting=lambda k: '',
    setSetting=lambda k, v: None, getLocalizedString=lambda i: '')
sys.modules['xbmcvfs'].translatePath = lambda p: p
sys.modules['xbmcvfs'].exists = os.path.exists
sys.modules['xbmcvfs'].mkdirs = lambda p: os.makedirs(p, exist_ok=True)


def load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


# ------------------------------------------------------------------ telescope realdebrid: run_bounded / hash_of
sys.path.insert(0, TELE)
RD = importlib.import_module('resources.lib.realdebrid')
t0 = time.time()
res = RD.run_bounded([lambda: 1, lambda: time.sleep(5) or 2, lambda: 1 / 0], per_call=0.3)
took = time.time() - t0
check(res[0] == (True, 1), 'run_bounded: a quick call answers')
check(res[1] == (False, 'timeout'), 'run_bounded: a slow call is given up as timeout')
check(res[2][0] is False and 'ZeroDivisionError' in res[2][1], 'run_bounded: an error is reported, not raised')
check(took < 1.5, 'run_bounded: returns within the per-call limit (%.2fs), never joins the slow thread' % took)
H = 'a' * 40
check(RD.hash_of({'doc_id': 'rd:%s:3' % H.upper()}) == H, 'hash_of: key-mode doc_id')
check(RD.hash_of({'rd': {'hash': H}}) == H, 'hash_of: hash mode')
check(RD.hash_of({'url': 'https://t.example/realdebrid/TOKEN/%s/null/0/f.mkv' % H}) == H, 'hash_of: one hash in the url')
check(RD.hash_of({'url': 'https://t.example/%s/%s' % (H, 'b' * 40)}) == '', 'hash_of: two hashes = none')


class FakeRD(RD.RealDebrid):
    def __init__(self):
        self.s = {'rd_token': 'T'}
        self.calls = 0

        class Http(object):
            def request(s2, method, url, timeout=None, headers=None):
                self.calls += 1
                assert 'addMagnet' not in url and method == 'GET'
                return types.SimpleNamespace(status_code=200, json=lambda: [
                    {'hash': H, 'status': 'downloaded'}, {'hash': 'c' * 40, 'status': 'downloading'}])
        self.http = Http()


f = FakeRD()
rows = [{'doc_id': 'rd:%s:0' % H}, {'doc_id': 'rd:%s:0' % ('c' * 40)}]
f.tag_owned(rows)                       # first call: starts the background look, tags nothing yet
for _ in range(50):
    if getattr(f, '_owned', None):
        break
    time.sleep(0.02)
f.tag_owned(rows)
check(rows[0].get('rd_owned') is True and not rows[1].get('rd_owned'), 'tag_owned: only a downloaded torrent of the account')
check(f.calls == 1, 'tag_owned: one GET, cached (no addMagnet, no resolve)')

# ------------------------------------------------------------------ telescope router.range_check (K1)

src = open(os.path.join(TELE, 'resources', 'lib', 'router.py'), encoding='utf-8').read()
i, j = src.index('def range_check('), src.index('\n\n\ndef ', src.index('def range_check('))
ns = {'RANGE_CHECK_S': 2}
exec(src[i:j], ns)
rc = ns['range_check']


def opener_code(code):
    def op(req, timeout=None):
        if code >= 400:
            raise urllib.error.HTTPError(req.full_url, code, 'x', {}, None)
        return types.SimpleNamespace(status=code, getcode=lambda: code, close=lambda: None)
    return op


def opener_raise(exc):
    def op(req, timeout=None):
        raise exc
    return op


import socket
check(rc('https://h.example/f.mkv', 2, opener_code(206)) == 'ok', 'range_check: 206 = ok')
check(rc('https://h.example/f.mkv', 2, opener_code(404)).startswith('dead'), 'range_check: 404 = dead')
check(rc('https://h.example/f.mkv', 2, opener_code(503)).startswith('dead'), 'range_check: 503 = dead')
check(rc('https://h.example/f.mkv', 2, opener_code(405)) == 'ok', 'range_check: 405 (no ranges) is not dead')
check(rc('https://h.example/f.mkv', 2, opener_raise(socket.timeout())) == 'slow', 'range_check: no answer = slow (kept)')
check(rc('https://h.example/f.mkv', 2, opener_raise(urllib.error.URLError(socket.timeout()))) == 'slow',
      'range_check: wrapped timeout = slow')
check(rc('https://h.example/f.mkv', 2, opener_raise(urllib.error.URLError('refused'))).startswith('dead'),
      'range_check: refused = dead')
check(rc('http://127.0.0.1:1234/stream/x', 2, opener_raise(AssertionError())) == 'ok', 'range_check: the local server is not asked')
check(rc('plugin://x', 2, opener_raise(AssertionError())) == 'ok', 'range_check: non-http is not asked')
check(rc('https://h.example/f.mkv|Referer=x', 2, opener_code(206)) == 'ok', 'range_check: Kodi |header suffix handled')
check('START_WAIT = 12' in src and 'RANGE_CHECK_S = 2' in src, 'router: START_WAIT 12, Range check 2 s')

# ------------------------------------------------------------------ telescope sources: no silent drops
ssrc = open(os.path.join(TELE, 'resources', 'lib', 'sources.py'), encoding='utf-8').read()
check("c['probe'] = 'error'" not in ssrc, 'probe: a failed read is never "error" (listed untested)')
check('hidden.append(c)' in ssrc and "'mismatch' if c.get('probe') == 'mismatch' else 'badfmt'" in ssrc,
      'probe: mismatch / bad container counted as hidden with a reason')
check("ok = [c for c in ok if c.get('smooth', True)] or ok" not in ssrc, 'probe: hide_slow no longer removes rows')
LS = importlib.import_module('resources.lib.sources')


class S(object):
    _link_rate = 1
    rate_caps = lambda self: (50000, 50000)


cands = [{'size': 10 * 1048576, 'duration': 1000, 'score': 50, 'backend': 'tg'},
         {'size': 9000 * 1048576, 'duration': 1000, 'score': 60, 'backend': 'tg'}]
kept, n = LS.Finder.playable(S(), cands, 1000) if hasattr(LS, 'Finder') else (None, None)
if kept is not None:
    check(len(kept) == 2 and n >= 1 and any(c.get('heavy') for c in kept), 'playable: a too-heavy row is kept with heavy=True')
    s0 = [c['score'] for c in kept if c.get('heavy')][0]
    kept2, _ = LS.Finder.playable(S(), kept, 1000)
    check([c['score'] for c in kept2 if c.get('heavy')][0] == s0, 'playable: judged twice, penalised once')
else:
    check(False, 'sources.Finder class found')
po = {}
for lang in ('en_gb', 'he_il', 'ru_ru'):
    t = open(os.path.join(TELE, 'resources', 'language', 'resource.language.%s' % lang, 'strings.po'), encoding='utf-8').read()
    po[lang] = all('#%d"' % k in t for k in range(30992, 30998))
check(all(po.values()), 'strings 30992-30997 in en / he / ru')
rec = importlib.import_module('resources.lib.recommend')
check(rec.hidden_info({'hidden': {'mismatch': 2, 'badfmt': 1}, 'hidden_n': 3}) == (3, [('mismatch', 2), ('badfmt', 1)]),
      'hidden_info: the link-test reasons are listed')

# ------------------------------------------------------------------ nova: yt filter, mysources shape, syncdoc, radio
sys.path.remove(TELE)
for k in [k for k in sys.modules if k == 'resources' or k.startswith('resources.')]:
    del sys.modules[k]
sys.path.insert(0, NOVA)
yt = importlib.import_module('resources.lib.yt')
check(yt.blocked({'badges': [{'metadataBadgeRenderer': {'style': 'BADGE_STYLE_TYPE_MEMBERS_ONLY'}}]}), 'yt: members-only blocked')
check(yt.blocked({'badgeViewModel': {'badgeStyle': 'BADGE_MEMBERS_ONLY'}}), 'yt: the members-only badge of the new layout')
check(yt.blocked({'upcomingEventData': {'startTime': '1'}}), 'yt: a premiere not started is blocked')
check(not yt.blocked({'videoId': 'a', 'title': {'runs': [{'text': 'x'}]}}), 'yt: a normal video passes')
data = {'contents': [{'videoRenderer': {'videoId': 'v1', 'title': {'runs': [{'text': 'one'}]}}},
                     {'videoRenderer': {'videoId': 'v2', 'title': {'runs': [{'text': 'two'}]},
                                        'badges': [{'metadataBadgeRenderer': {'style': 'BADGE_STYLE_TYPE_MEMBERS_ONLY'}}]}}]}
check([v['id'] for v in yt._items(data)] == ['v1'], 'yt: _items leaves out the members-only row')

common = importlib.import_module('resources.lib.common')
check(all(len(common.STRINGS[k]) == 3 for k in ('my_sources', 'lf_untested', 'lf_slow', 'lf_hidden')), 'common STRINGS he/en/ru')
ms = importlib.import_module('resources.lib.mysources')
common.save(ms.FILE, [{'id': 'a1', 'type': 'm3u', 'name': 'A', 'url': 'https://x.example/a.m3u', 'kinds': ['live'],
                       'content': 'live', 'on': True, 'prio': 0, 'added': 1, 'check': None, 'ai': None, 'target': 'self'}])
lst = ms.load_list()
check(len(lst) == 1 and lst[0]['id'] == 'a1', 'mysources: a bare list (old shape) still reads')
ms.save_list(lst)
raw = json.load(open(os.path.join(common.PROFILE, ms.FILE), encoding='utf-8'))
check(isinstance(raw, dict) and raw['items'][0]['id'] == 'a1', 'mysources: saved as {"items": [...]}')
check([r['id'] for r in ms.load_list()] == ['a1'], 'mysources: the new shape reads back')

sd = importlib.import_module('resources.lib.syncdoc')
spec = [s for s in sd.KEYED if s[0] == 'mysrc'][0]
check(spec[2] == 'mysources.json' and [s for s in sd.KEYED if s[0] == 'radio'][0][2] == 'radio.json', 'syncdoc: mysrc + radio KEYED')
val = {'items': [{'id': 'a1', 'url': 'u1'}, {'id': 'b2', 'url': 'u2', 'local': True}, {'id': 'a1', 'url': 'dup'}]}
its = sd.items_of(spec, val)
check([k for k, _ in its] == ['a1'], 'syncdoc: rows keyed by id, local rows and duplicates not synced')
back = sd.flat_of(spec, its, val)
check([e['id'] for e in back['items']] == ['a1', 'b2'], 'syncdoc: flat_of keeps this device\'s local rows')
au = importlib.import_module('resources.lib.autosync')
check('mysources.json' in au.FILES and 'radio.json' in au.FILES, 'autosync: both files sync')

common.save('radio.json', {'own': [{'url': 'https://r.example/live', 'name': 'Mine'}, {'url': ''}, 'junk']})
radio = importlib.import_module('resources.lib.radio')
check([r['url'] for r in radio.own_stations()] == ['https://r.example/live'], 'radio: own stations read, bad rows skipped')
common.save('radio.json', 'broken')
check(radio.own_stations() == [], 'radio: a broken file is an empty list')

svc = open(os.path.join(NOVA, 'service.py'), encoding='utf-8').read()
check("c.sock.settimeout(10)" in svc and "_sup.loop(mon, _iptv_tick" in svc and
      "int(ADDON.getSetting('iptv_refresh_h')" not in svc, 'service: K1 loop guard, K3 10 s, no int() on the setting')
dflt = open(os.path.join(NOVA, 'default.py'), encoding='utf-8').read()
check(all(("'%s':" % a) in dflt for a in ('ais', 'mysrc', 'mysrc_add', 'mysrc_del', 'mysrc_check', 'mysrc_move', 'mysrc_toggle')),
      'default.py: ais + mysrc routes')
srv = open(os.path.join(NOVA, 'resources', 'lib', 'services.py'), encoding='utf-8').read()
check("d.input('manifest.json'" not in srv and 'a=mysrc_add&type=stremio' in srv, 'services: Stremio goes through My sources')

print('KODI 7.0.3 TESTS OK' if not bad else 'KODI 7.0.3 TESTS: %d problems' % len(bad))
sys.exit(1 if bad else 0)
